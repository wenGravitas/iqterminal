"""Small input controls for matched workload selection and latency pooling."""

from copy import deepcopy
from pathlib import Path
import runpy

module = runpy.run_path(str(Path(__file__).with_name("compare-clone-trials.py")))
compare, measure = module["compare"], module["measure"]
chart = dict(
    seed=0,
    start=1000,
    points=[[1, 1000, 1010, 1011], [2, 1400, 1410, 1411]],
    frames=[[1, 1020, 1030], [2, 1490, 1500]],
    acks=[[2, 2010]],
)
disk = dict(
    groups=["sharedSql"],
    activity=[[0, [0 if t < 1150 else 30 * 2**20], t * 10**6] for t in range(900, 1700, 10)],
)
rows = measure(chart, disk)
assert rows == [(1, 0, 30, 1000, True), (2, 400, 100, 600, False)]
runs = [
    (
        ["clone"],
        dict(startMs=(i + 1) * 120000, limitMiBps=i % 2 * 64, sha256=[str(i)]),
        deepcopy(rows),
    )
    for i in range(4)
]
runs[1][2][0] = (1, 0, 20, 1100, False)
runs[3][2][1] = (2, 400, 90, 600, False)
result = compare(runs)
assert result["pooled"][0]["misses"] == 2
assert result["pooled"][1]["misses"] == 1
assert result["pooled"][1]["sqlAtLeastOneSecond"] == 2
assert result["pairedQuiet"][1]["rows"] == 2
assert result["pairedQuiet"][1]["callbackMs"] == [90, 100, 100, 100]


def reject(change):
    altered = deepcopy(runs)
    change(altered)
    try:
        compare(altered)
    except (ValueError, AssertionError):
        return
    raise AssertionError("Invalid pair accepted")


reject(lambda r: r.pop())
reject(lambda r: r[1][0].append("mismatch"))
reject(lambda r: r[1][1].update(limitMiBps=0))
reject(lambda r: r[2][1].update(startMs=240001))
reject(lambda r: r[2][1].update(sha256=["0"]))
reject(lambda r: r[1][2].pop())
reject(lambda r: r[1][2].reverse())
print("Clone comparison controls passed")
