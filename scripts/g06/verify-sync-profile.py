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
        expected = ["system", "user", "trialSql", "sharedSql", "spotHistory", "perpHistory"]
        if "background" in capture.get("clone", {}):
            expected.append("mergeSql")
        assert groups == expected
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


def merge_stats(d, capture):
    load = d["merge"]
    assert d["writer"] and load["mode"] in ("buffered", "paced", "background")
    assert load["threshold"] == (1048576 if load["mode"] == "paced" else 0)
    hints = capture.get("hints", [])
    if load["mode"] == "background":
        assert len(hints) == 105
        assert sum(900000 <= n < 1200000 for _, _, n in hints) == 70
        assert sum(1900000 <= n < 2200000 for _, _, n in hints) == 35
        last = d["start"] * 1000000
        for a, b, _ in hints:
            assert last <= a <= b <= (d["start"] + 71000) * 1000000
            last = b
    else:
        assert not hints
    parts = load["parts"]
    assert int(parts["n"]) == 35 and int(parts["r"]) == 35 * 262144
    assert int(parts["level"]) >= 1 and int(parts["bytes"]) >= 70 * 2**20
    batches = load["batches"]
    assert len(batches) == 35
    for k, (begin, before, end) in enumerate(batches):
        due = d["start"] + 1000 + k * 2000
        assert due - 2 <= begin < due + 500 and begin <= before <= end < begin + 1500
    activity = capture["activity"]
    times = [row[2] / 1e6 for row in activity]
    assert times[0] <= d["start"] and times[-1] >= d["start"] + 111000
    # Non-overlapping quarter-second windows, selected by nearest completed
    # cgroup read at or before each boundary. Also retain rolling peaks.
    indices = [bisect_right(times, d["start"] + 250 * k) - 1 for k in range(445)]

    def stats(key):
        col = capture["groups"].index(key)

        def delta(i, j):
            return (activity[j][1][col] - activity[i][1][col]) / 1024

        windows = [delta(i, j) for i, j in zip(indices, indices[1:])]
        rolling = [
            delta(i, bisect_right(times, times[i] + 250) - 1)
            for i in range(indices[0], indices[-1])
            if times[i] + 250 <= times[indices[-1]]
        ]
        return dict(
            totalKiB=sum(windows),
            quarterKiB=distribution(windows),
            rollingPeakKiB=max(rolling),
            quartersAbove4MiB=sum(x > 4096 for x in windows),
        )

    return dict(
        mode=load["mode"],
        hints=len(hints),
        hintMs=distribution((b - a) / 1e6 for a, b, _ in hints) if hints else [],
        user=stats("user"),
        threshold=load["threshold"],
        parts=parts,
        insertPairMs=distribution(b - a for a, b, _ in batches),
        mergeMs=distribution(c - b for _, b, c in batches),
        quarterMs=distribution(times[j] - times[i] for i, j in zip(indices, indices[1:])),
        **({"mergeSql": stats("mergeSql")} if load.get("separate") else {}),
        trialSql=stats("trialSql"),
        sharedSql=stats("sharedSql"),
    )


def split_stats(d, capture, first, last):
    main = capture["clone"]
    split = "background" in main
    assert split == d["merge"].get("separate", False) == ("mergeSql" in capture["groups"])
    if not split:
        return {}
    assert main["limit"] == 0
    other = main["background"]
    limit, device = other["limit"], other["device"]
    assert device == main["device"] and limit in (0, 64 * 2**20)
    expected = [f"{device} rbps=max wbps={limit} riops=max wiops=max"] if limit else []
    assert other["before"] == other["after"] == expected
    memory = other["memory"]
    assert len(memory) == len(capture["activity"])
    assert all(len(r) == 2 and all(type(n) is int and n >= 0 for n in r) for r in memory)
    pending = [sum(pair) / 2**20 for pair in memory[first : last + 1]]
    return dict(
        background=dict(
            limitMiBps=limit // 2**20,
            ioMax=expected,
            dirtyAndWritebackMiB=distribution(pending),
            finalDirtyAndWritebackMiB=round(pending[-1], 2),
        )
    )


def clone_stats(d, capture):
    clone = capture["clone"]
    assert d["merge"]["mode"] == "buffered" and not capture.get("hints")
    assert re.fullmatch(r"sha256:[0-9a-f]{64}", clone["image"])
    assert re.fullmatch(r"[A-F0-9]{64}", clone["ddl"]) and clone["ddl"] == d["ddl"]
    limit, device = clone["limit"], clone["device"]
    assert limit in (0, 32 * 2**20, 64 * 2**20) and re.fullmatch(r"\d+:\d+", device)
    expected = [f"{device} rbps=max wbps={limit} riops=max wiops=max"] if limit else []
    assert clone["before"] == clone["after"] == expected
    memory, activity = clone["memory"], capture["activity"]
    assert len(memory) == len(activity)
    for pair in memory:
        assert len(pair) == 2 and all(type(n) is int and n >= 0 for n in pair)
    times = [row[2] / 1e6 for row in activity]
    first = bisect_left(times, d["start"])
    last = bisect_right(times, d["start"] + 111000) - 1
    assert 0 < first < last < len(times) - 1
    col = capture["groups"].index("trialSql")
    writes = [r[1][col] for r in activity]
    peak = []
    for i in range(first, last):
        if times[i] + 1000 > times[last]:
            break
        j = bisect_right(times, times[i] + 1000) - 1
        peak.append((writes[j] - writes[i]) / 2**20)
    # First confirmed SQL cut covering each execution after the seed.
    keys = [row[0] for row in d["acks"]]
    delays = []
    for key, due, committed, _ in d["points"][d["seed"] :]:
        ack = d["acks"][bisect_left(keys, key)][1]
        assert due <= committed <= ack
        delays.append(ack - committed)
    # Exclude the initial seed. The worker can process other appends
    # while the reserved SQL insert is outstanding.
    reservations = [b for kind, _, b in d["timings"] if kind == "reserve"][1:]
    confirmations = [a for kind, a, _ in d["timings"] if kind == "confirm"][1:]
    assert len(reservations) == len(confirmations) == len(keys)
    sql = [b - a for a, b in zip(reservations, confirmations, strict=True)]
    pending = [sum(pair) / 2**20 for pair in memory[first : last + 1]]
    return dict(
        **split_stats(d, capture, first, last),
        image=clone["image"],
        schemaSha256=clone["ddl"],
        device=device,
        ioMax=expected,
        limitMiBps=limit // 2**20,
        commitToSqlConfirmationMs=distribution(delays),
        confirmationsAtLeastOneSecond=sum(delay >= 1000 for delay in delays),
        reservationToConfirmationStartMs=distribution(sql),
        peakOneSecondMiB=round(max(peak), 2),
        dirtyAndWritebackMiB=distribution(pending),
        finalDirtyAndWritebackMiB=round(pending[-1], 2),
        drainTailMs=round(times[last] - d["merge"]["batches"][-1][2], 2),
    )


def profile(d, log, capture=None):
    assert (capture is not None) == d.get("writer", False)
    assert bool(d.get("ddl")) == (capture is not None and "clone" in capture)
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
        **({"merge": merge_stats(d, capture)} if d.get("merge") else {}),
        **({"clone": clone_stats(d, capture)} if d.get("ddl") else {}),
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
