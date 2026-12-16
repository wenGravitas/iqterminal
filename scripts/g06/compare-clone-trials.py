"""Reverify alternating G06b captures and pool individual execution latencies."""

from bisect import bisect_left, bisect_right
from hashlib import sha256
import json
from pathlib import Path
import runpy
import sys

sync = runpy.run_path(str(Path(__file__).with_name("verify-sync-profile.py")))
distribution = sync["distribution"]


def measure(d, disk):
    frames, acks = d["frames"], d["acks"]
    draw_keys = [row[0] for row in frames]
    sql_keys = [row[0] for row in acks]
    activity = disk["activity"]
    times = [r[2] / 1e6 for r in activity]
    shared = disk["groups"].index("sharedSql")
    rows = []
    for key, due, committed, _ in d["points"][d["seed"] :]:
        # Fixed relative to scheduled arrival, independent of observed delay.
        i, j = bisect_right(times, due - 50) - 1, bisect_left(times, due + 200)
        assert 0 <= i < j < len(times)
        delta = activity[j][1][shared] - activity[i][1][shared]
        busy = delta * 1000 >= 100 * 2**20 * (times[j] - times[i])
        callback = frames[bisect_left(draw_keys, key)][2]
        ack = acks[bisect_left(sql_keys, key)][1]
        rows.append((key, due - d["start"], callback - due, ack - committed, busy))
    return rows


def summary(rows):
    if not rows:
        return {"rows": 0}
    return dict(
        rows=len(rows),
        callbackMs=distribution(r[2] for r in rows),
        misses=sum(r[2] >= 100 for r in rows),
        sqlMs=distribution(r[3] for r in rows),
        sqlAtLeastOneSecond=sum(r[3] >= 1000 for r in rows),
        sharedBusy=sum(r[4] for r in rows),
    )


def verify(path, expected):
    def read(name):
        return (path / name).read_bytes()

    fixture = read("input.json")
    assert sha256(fixture).hexdigest() == sync["chart"]["base"]["fixture"]
    raw, counters, trace = read("chart.json"), read("disk.json"), read("sync.log")
    d, disk = json.loads(raw), json.loads(counters)
    chart = sync["chart"]["verify"](json.loads(fixture), d)
    profile = sync["profile"](d, trace.decode(), disk)
    clone = profile["clone"]
    split = "background" in clone
    assert clone.get("background", clone)["limitMiBps"] == expected
    assert chart["finalBars"] == chart["expectedBars"] == 310
    assert chart["liveRows"] == 3926 and len(chart["reopensMs"]) == 6
    rows = measure(d, disk)
    stats = summary(rows)
    assert stats["callbackMs"] == chart["callback"]
    assert stats["misses"] == chart["liveRows"] - chart["under100"]
    assert stats["sqlMs"] == clone["commitToSqlConfirmationMs"]
    assert stats["sqlAtLeastOneSecond"] == clone["confirmationsAtLeastOneSecond"]
    merge = profile["merge"]
    ident = [clone[k] for k in ("image", "schemaSha256", "device")] + [merge["parts"]]
    extra = {}
    if split:
        ident.append("split")
        assert clone["limitMiBps"] == 0 and not clone["ioMax"]
        assert merge["mergeSql"]["totalKiB"] > 0 and merge["trialSql"]["totalKiB"] > 0
        extra = dict(
            background=merge["mergeSql"],
            backgroundPolicy=clone["background"],
            executionLimitMiBps=clone["limitMiBps"],
        )
    report = dict(
        **extra,
        startMs=d["start"],
        limitMiBps=expected,
        **stats,
        sha256=[sha256(b).hexdigest() for b in (raw, counters, trace)],
        trial=merge["trialSql"],
        shared=merge["sharedSql"],
        mergeMs=merge["mergeMs"],
        delayCallbackMs=chart["duringDelay"],
        lagBound=chart["peakLagUpperBound"],
        sqlWrites=chart["sqlWrites"],
        reopensMs=chart["reopensMs"],
        frames=chart["frames"],
        wire=chart["wireFrames"],
        lateByStage=chart["lateByStage"],
        walSyncMs=profile["walSync"],
        dirtyMiB=clone["dirtyAndWritebackMiB"],
        finalDirtyMiB=clone["finalDirtyAndWritebackMiB"],
        diskGapMs=profile["disk"]["gapMs"],
    )
    return ident, report, rows


def compare(runs):
    assert len(runs) >= 4 and len(runs) % 2 == 0
    ident = runs[0][0]
    previous_end = 0
    seen = set()
    for i, (identity, report, rows) in enumerate(runs):
        assert identity == ident and report["limitMiBps"] == 64 * (i % 2)
        assert report["startMs"] > previous_end and rows
        previous_end = report["startMs"] + rows[-1][1]
        for digest in report["sha256"]:
            assert digest not in seen
            seen.add(digest)

    pooled = [[], []]
    matched = [[], []]
    for a, b in zip(runs[::2], runs[1::2], strict=True):
        for left, right in zip(a[2], b[2], strict=True):
            assert left[:2] == right[:2]
            for i, row in enumerate((left, right)):
                pooled[i].append(row)
                if not left[4] and not right[4]:
                    matched[i].append(row)
    return dict(
        identity=ident,
        runs=[run[1] for run in runs],
        pooled=[summary(rows) for rows in pooled],
        pairedQuiet=[summary(rows) for rows in matched],
    )


if __name__ == "__main__":
    if not __debug__:
        sys.exit("Run without Python optimization to enable verification")
    print(
        json.dumps(
            compare([verify(Path(path), 64 * (i % 2)) for i, path in enumerate(sys.argv[1:])]),
            indent=2,
        )
    )
