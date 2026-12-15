"""Aggregate passive memory samples and bounded read-only ClickHouse counters."""

from bisect import bisect_left
from hashlib import sha256
import json
from pathlib import Path
import sys


def verify(data):
    events = data["events"]
    assert data["fields"] == [
        "WriteBufferFromFileDescriptorWriteBytes",
        "InsertedBytes",
        "MergedUncompressedBytes",
        "MergeTreeDataWriterCompressedBytes",
        "OSWriteBytes",
    ]
    assert len(events) == 71
    rows = data["memory"]
    assert len(rows) > 3000
    times = [r[1] for r in rows]
    for i, row in enumerate(rows):
        assert len(row) == 5 and all(type(v) is int and v >= 0 for v in row)
        assert row[0] <= row[1]
        if i:
            assert 0 < row[0] - times[i - 1] < 100000000 and row[2] >= rows[i - 1][2]
    intervals = []
    for a, b in zip(events, events[1:]):
        assert a[0] <= a[1] < b[0] <= b[1] and 0.75e9 < b[1] - a[1] < 1.25e9
        assert len(a[2]) == len(b[2]) == 5 and all(0 <= x <= y for x, y in zip(a[2], b[2]))
        i, j = [bisect_left(times, p[1]) for p in (a, b)]
        assert j < len(times) and i < j
        left, right = rows[i], rows[j]
        intervals.append(
            dict(
                offsetSec=round((a[1] - times[0]) / 1e9, 3),
                writtenMiB=round((right[2] - left[2]) / 2**20, 2),
                dirtyChangeMiB=round((right[3] - left[3]) / 2**20, 2),
                peakWritebackMiB=round(max(row[4] for row in rows[i : j + 1]) / 2**20, 2),
                eventDeltaMiB=[round((y - x) / 2**20, 2) for x, y in zip(a[2], b[2])],
            )
        )
    return dict(fields=data["fields"], intervals=intervals, samples=len(rows))


if __name__ == "__main__":
    raw = (Path(sys.argv[1]) / "events.json").read_bytes()
    print(json.dumps(dict(sha256=sha256(raw).hexdigest(), **verify(json.loads(raw)))))
