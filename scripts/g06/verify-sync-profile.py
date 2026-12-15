"""Correlate the private Node process's sync syscalls with journal transactions."""

from bisect import bisect_left, bisect_right
from hashlib import sha256
import json
from pathlib import Path
import re
import runpy
import sys

chart = runpy.run_path(str(Path(__file__).with_name("verify-chart-trial.py")))
distribution = chart["distribution"]


def disk_stats(d, capture, calls):
    """Compare equal lookback windows, separately reporting activity across slow calls."""
    assert d["writer"] is True and d["pages"] == 1000 and not d["handoff"]
    names = capture["devices"]
    assert len(set(names)) == len(names) == 3
    rows = capture["samples"]
    assert 2 <= len(rows) <= 60000
    times = []
    for start, end, *devices in rows:
        assert len(devices) == 3 and start <= end and (not times or times[-1] < start / 1e6)
        for counters in devices:
            assert len(counters) == 17 and all(type(v) is int and v >= 0 for v in counters)
        times.append(end / 1e6)
    gaps = [b - a for a, b in zip(times, times[1:])]
    assert max(gaps) <= 50 and times[0] < calls[0][0] - 25 and times[-1] > calls[-1][1]

    # system includes all three shared services and the disposable SQL process.
    # user includes the Node writer and browser. Do not add nested counters.
    activity = capture.get("activity", [])
    groups = capture.get("groups", [])
    stamps = []
    if "activity" in capture or "groups" in capture:
        assert groups == ["system", "user", "trialSql", "sharedSql", "spotHistory", "perpHistory"]
        assert len(activity) == (len(rows) + 3) // 4
        for index, (start, values, end) in enumerate(activity):
            assert rows[index * 4][1] <= start <= end
            assert len(values) == len(groups) and all(type(v) is int and v >= 0 for v in values)
            if index:
                assert (
                    0 < start - activity[index - 1][2] and end - activity[index - 1][2] <= 75000000
                )
                assert all(a <= b for a, b in zip(activity[index - 1][1], values, strict=True))
            stamps.append(end / 1e6)
        assert stamps[0] < calls[0][0] - 50 and stamps[-1] > calls[-1][1]

    def group_window(a, b):
        i, j = bisect_right(stamps, a) - 1, bisect_left(stamps, b)
        assert 0 <= i < j < len(activity)
        return dict(
            durationMs=round(stamps[j] - stamps[i], 2),
            writeKiB={
                name: (activity[j][1][k] - activity[i][1][k]) / 1024
                for k, name in enumerate(groups)
            },
        )

    def window(i, j):
        assert 0 <= i < j < len(times)
        left, right = rows[i][2:], rows[j][2:]

        # Linux block stat fields are cumulative except in-flight requests.
        def delta(dev, field):
            n = right[dev][field] - left[dev][field]
            assert n >= 0
            return n

        duration = times[j] - times[i]
        return dict(
            durationMs=round(duration, 2),
            mdWriteMiBps=round(delta(0, 6) * 1000 / (2048 * duration), 2),
            mdReadMiBps=round(delta(0, 2) * 1000 / (2048 * duration), 2),
            peakInFlight=max(max(row[3][8], row[4][8]) for row in rows[i : j + 1]),
            flushCount=[delta(k, 15) for k in (1, 2)],
            flushMs=[delta(k, 16) for k in (1, 2)],
            writeMs=[delta(k, 7) for k in (1, 2)],
        )

    slow, ordinary, events = [], [], []
    late = set()
    frame = 0
    for key, due, ack, _ in d["points"][d["seed"] :]:
        while d["frames"][frame][0] < key:
            frame += 1
        if d["frames"][frame][2] - due >= 100:
            late.add((key, due, ack))
    overlapped = set()
    missing = []
    for a, b, target in calls:
        if target != "-wal":
            continue
        i = bisect_right(times, a - 25) - 1
        j = bisect_right(times, a) - 1
        if j <= i or max(a - times[j], a - 25 - times[i]) >= 15:
            # Incomplete lookbacks stay in the latency distribution. Require
            # complete coverage for every slow sync before interpreting it.
            assert b - a < 80
            missing.append(round(b - a, 3))
            continue
        prior = window(i, j)
        if activity:
            # Last complete cgroup sample before entry, no look-ahead.
            right = bisect_right(stamps, a) - 1
            prior["groups"] = group_window(a - 50, stamps[right])
            # Compare the same 250 ms around entry regardless of call length.
            # Report actual bracketing widths and normalize bytes by width.
            prior["fixed"] = group_window(a - 50, a + 200)
        if b - a < 80:
            ordinary.append(prior)
            continue
        slow.append(prior)
        overlapped.update(key for key, due, ack in late if due < b and ack > a)
        k = bisect_left(times, b)
        assert times[k] - b < 15
        events.append(
            dict(
                offsetMs=round(a - d["start"], 2),
                syncMs=round(b - a, 2),
                prior=prior,
                spanning=window(j, k),
                **({"groups": group_window(a - 50, b)} if activity else {}),
            )
        )

    def group_stats(group):
        def rate(row, key):
            return row["fixed"]["writeKiB"][key] * 1000 / (1024 * row["fixed"]["durationMs"])

        return dict(
            priorKiB={
                key: distribution(row["groups"]["writeKiB"][key] for row in group) for key in groups
            },
            fixedMs=distribution(row["fixed"]["durationMs"] for row in group),
            fixedMiBps={key: distribution(rate(row, key) for row in group) for key in groups},
            sharedAbove100MiBps=sum(rate(row, "sharedSql") >= 100 for row in group),
        )

    def summary(group):
        if not group:
            return dict(count=0)
        return dict(
            count=len(group),
            **(group_stats(group) if activity else {}),
            **{
                key: distribution(row[key] for row in group)
                for key in ("durationMs", "mdWriteMiBps", "mdReadMiBps", "peakInFlight")
            },
            busy=sum(row["peakInFlight"] >= 8 for row in group),
            priorFlushMs=[distribution(row["flushMs"][k] for row in group) for k in (0, 1)],
        )

    return dict(
        **(
            {
                "groupTotals": group_window(calls[0][0], calls[-1][1]),
                "groupGapMs": distribution(b - a for a, b in zip(stamps, stamps[1:])),
            }
            if activity
            else {}
        ),
        incompleteOrdinarySyncMs=missing,
        missedCallbacks=len(late),
        missesOverlappingSlowSyncBeforeAck=len(overlapped),
        devices=names,
        samples=len(rows),
        gapMs=distribution(gaps),
        scanMs=distribution((r[1] - r[0]) / 1e6 for r in rows),
        ordinaryPrior=summary(ordinary),
        slowPrior=summary(slow),
        slowEvents=events,
    )


def profile(d, log, capture=None):
    assert (capture is not None) == d.get("writer", False)
    # Exclude first-open and last-close work from the hot path.
    intervals = d["intervals"]
    assert len(intervals) == len(d["timings"])
    syncs = []
    for line in log.splitlines():
        if "sync(" not in line or "g06b.sqlite" not in line:
            continue
        match = re.fullmatch(
            r"(\d+\.\d+) f(?:data)?sync\(\d+<.+/g06b\.sqlite(-wal|-journal)?>\)\s+= 0 <(\d+\.\d+)>",
            line,
        )
        assert match, "Unexpected journal sync"
        start = float(match[1]) * 1000
        if intervals[0][0] <= start <= intervals[-1][1]:
            syncs.append((start, start + float(match[3]) * 1000, match[2]))
    pos = 0
    checkpoints = []
    ordinary = []
    outside = []
    serialized = []
    for (a, b), (kind, lo, hi) in zip(intervals, d["timings"], strict=True):
        assert abs(a - lo) < 3 and abs(b - hi) < 3 and a <= b
        hits = []
        while pos < len(syncs) and syncs[pos][0] <= b:
            x, y, target = syncs[pos]
            assert x >= a - 1 and y <= b + 1
            hits.append(target)
            pos += 1
        assert "-wal" in hits
        (checkpoints if None in hits else ordinary).append(b - a)
        if b - a >= 80:
            serialized.append([kind, round(b - a, 2), None in hits])
    assert pos == len(syncs)
    syncMs = sum(y - x for x, y, _ in syncs)
    txnMs = sum(b - a for a, b in intervals)
    gaps = [(a, b) for a, b in d["loop"] if b - a >= 50]
    for a, b in gaps:
        outside.append(
            b - a - sum(max(0, min(b, y) - max(a, x)) for x, y in intervals if x < b and y > a)
        )
    return dict(
        **({"disk": disk_stats(d, capture, syncs)} if capture is not None else {}),
        pages=d["pages"],
        transactions=len(intervals),
        transactionMs=round(txnMs, 2),
        syncMs=round(syncMs, 2),
        syncSharePct=round(100 * syncMs / txnMs, 2),
        walSync=distribution(y - x for x, y, target in syncs if target == "-wal"),
        checkpointTransactions=[round(v, 2) for v in checkpoints],
        otherTransactions=distribution(ordinary),
        slowTransactions=serialized,
        loopGaps50=len(gaps),
        maximumGapMs=round(max((b - a for a, b in d["loop"]), default=0), 2),
        gapMs=round(sum(b - a for a, b in gaps), 2),
        outsideTransactionsMs=round(sum(outside), 2),
    )


if __name__ == "__main__":
    root = Path(sys.argv[1])
    payload = (root / "input.json").read_bytes()
    assert sha256(payload).hexdigest() == chart["base"]["fixture"]
    data = (root / "chart.json").read_bytes()
    trace = (root / "sync.log").read_bytes()
    d = json.loads(data)
    disk = (root / "disk.json").read_bytes() if d.get("writer") else None
    result = chart["verify"](json.loads(payload), d)
    print(
        json.dumps(
            dict(
                **result,
                profile=profile(d, trace.decode(), json.loads(disk) if disk else None),
                **({"diskSha256": sha256(disk).hexdigest()} if disk else {}),
                traceSha256=sha256(trace).hexdigest(),
                sha256=sha256(data).hexdigest(),
            )
        )
    )
