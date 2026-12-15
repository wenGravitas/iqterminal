"""Correlate the private Node process's sync syscalls with journal transactions."""

from hashlib import sha256
import json
from pathlib import Path
import re
import runpy
import sys

chart = runpy.run_path(str(Path(__file__).with_name("verify-chart-trial.py")))
distribution = chart["distribution"]


def profile(d, log):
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
    result = chart["verify"](json.loads(payload), d)
    print(
        json.dumps(
            dict(
                **result,
                profile=profile(d, trace.decode()),
                traceSha256=sha256(trace).hexdigest(),
                sha256=sha256(data).hexdigest(),
            )
        )
    )
