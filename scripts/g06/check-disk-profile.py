"""Small deterministic controls for the G06b device counter verifier."""

from copy import deepcopy
from pathlib import Path
import runpy

stats = runpy.run_path(str(Path(__file__).with_name("verify-sync-profile.py")))["disk_stats"]
chart = dict(
    writer=True,
    pages=1000,
    handoff=False,
    points=[[1, 90, 201, 202], [2, 390, 415, 416]],
    frames=[[1, 210, 220], [2, 420, 430]],
    seed=0,
    start=90,
)
calls = [(100, 200, "-wal"), (400, 415, "-wal")]
groups = ["system", "user", "trialSql", "sharedSql", "spotHistory", "perpHistory"]
samples, activity = [], []
for ms in range(0, 705, 5):
    counters = [0] * 17
    counters[8] = 18 if ms == 85 else 1
    ns = ms * 1000000
    samples.append([ns, ns, counters, counters, counters])
    if ms % 20 == 0:
        written = 64 * 1024**2 if ms >= 120 else 0
        activity.append([ns, [written, 0, 0, written, 0, 0], ns])
capture = dict(devices=["md", "a", "b"], samples=samples, groups=groups, activity=activity)
result = stats(chart, capture, calls)
assert result["slowPrior"]["busy"] == 1
assert result["slowPrior"]["priorKiB"]["sharedSql"] == [0] * 4
assert result["slowPrior"]["sharedAbove100MiBps"] == 1
assert result["ordinaryPrior"]["sharedAbove100MiBps"] == 0
assert result["missesOverlappingSlowSyncBeforeAck"] == result["missedCallbacks"] == 1


def reject(change):
    altered = deepcopy(capture)
    change(altered)
    try:
        stats(chart, altered, calls)
    except AssertionError:
        return
    raise AssertionError("Invalid trace accepted")


reject(lambda d: d["samples"].pop())
reject(lambda d: d["devices"].append("extra"))
reject(lambda d: d["samples"][4][2].pop())
reject(lambda d: d["samples"].reverse())
reject(lambda d: d["activity"][7][1].__setitem__(3, 0))
reject(lambda d: d["groups"].reverse())
print("G06b disk profile controls passed")

clone_stats = runpy.run_path(str(Path(__file__).with_name("verify-sync-profile.py")))["clone_stats"]
ddl = "D" * 64
line = ["9:3 rbps=max wbps=33554432 riops=max wiops=max"]
ticks = [[i * 10**6, [0, 0, i * 1024], i * 10**6] for i in range(0, 111300, 100)]
policy = dict(
    ddl=ddl,
    image="sha256:" + "a" * 64,
    device="9:3",
    limit=32 * 2**20,
    before=line,
    after=line,
    memory=[[0, 0] for _ in ticks],
)
data = dict(chart, ddl=ddl, merge=dict(mode="buffered", batches=[[0, 0, 69000]]), acks=[[2, 500]])
observed = dict(groups=groups, activity=ticks, clone=policy)
data["timings"] = [
    ["reserve", 0, 1],
    ["confirm", 2, 3],
    ["reserve", 420, 430],
    ["confirm", 480, 490],
]
report = clone_stats(data, observed)
assert report["reservationToConfirmationStartMs"] == [50] * 4
assert report["commitToSqlConfirmationMs"] == [85, 299, 299, 299]
assert report["peakOneSecondMiB"] == 0.98
for override in (
    dict(before=[]),
    dict(after=[]),
    dict(memory=[]),
    dict(limit=0),
    dict(ddl="A" * 64),
):
    try:
        clone_stats(data, dict(observed, clone=dict(policy, **override)))
    except AssertionError:
        continue
    raise AssertionError("Invalid clone accepted")
print("G06b clone controls passed")

# A split trial can only apply the bandwidth cap to the merger.
bg_line = ["9:3 rbps=max wbps=67108864 riops=max wiops=max"]
bg = dict(device="9:3", limit=64 * 2**20, before=bg_line, after=bg_line, memory=policy["memory"])
split_policy = dict(policy, limit=0, before=[], after=[], background=bg)
split_capture = dict(
    observed,
    clone=split_policy,
    groups=groups + ["mergeSql"],
    activity=[[lo, values + [0], hi] for lo, values, hi in ticks],
)
split_data = dict(data, merge=dict(data["merge"], separate=True))
split_report = clone_stats(split_data, split_capture)
assert split_report["limitMiBps"] == 0 and split_report["background"]["limitMiBps"] == 64
for override in (
    dict(policy, background=bg),
    dict(split_policy, background=dict(bg, after=[])),
    dict(split_policy, background=dict(bg, device="9:4")),
    dict(split_policy, background=dict(bg, memory=[])),
    dict(split_policy, background=dict(bg, limit=0)),
    dict(split_policy, background=dict(bg, limit=32 * 2**20, before=line, after=line)),
    dict(policy, limit=0, before=[], after=[]),
):
    try:
        clone_stats(split_data, dict(split_capture, clone=override))
    except AssertionError:
        continue
    raise AssertionError("Invalid split policy accepted")
print("G06b split controls passed")
