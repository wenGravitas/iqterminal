"""Offline check of the G06 private trial. Pass the successful capture directory."""
import hashlib
import json
import sys
from decimal import Decimal, getcontext
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "g05"))
from trev_oracle import replay

if not __debug__ or len(sys.argv) != 2:
    raise SystemExit("Run without -O and pass PRIVATE_CAPTURE_DIRECTORY")
getcontext().prec = 80
root = Path(sys.argv[1])
receipt = json.loads((Path(__file__).resolve().parents[2] /
                      "docs/production-charting-review-r1/results/g06-maintained-live.json").read_bytes())
domain = receipt["domain"]
assert domain["spec"] == dict(version=1, kind="trend-reversal", distanceUnit="ticks",
                              continuation="12", reversal="8")
financial = receipt["financial"]
store = root / "products" / ("formation-v1-" + receipt["product"])


def verified(path, digest, size=None):
    raw = path.read_bytes()
    assert size is None or len(raw) == size
    assert hashlib.sha256(raw).hexdigest() == digest, path.name
    return json.loads(raw)


def load(ref):
    return verified(store / ("object-" + ref["hash"]), ref["hash"], ref["bytes"])


def capture(name):
    return verified(root / (name + ".json"), financial["sha256"][name])


raw = capture("rows")
previous = None
cursor = domain["firstId"] - 1
pins = {financial[k]["revision"]: k for k in ("formation", "last")}
for revision in range(1, financial["last"]["revision"] + 1):
    commit = json.loads((store / f"commit-{revision}").read_bytes())
    version = load(commit)
    assert version["previous"] == previous and version["revision"] == revision
    assert version["product"] == receipt["product"] and version["incarnation"] == receipt["incarnation"]
    assert version["firstId"] == domain["firstId"] and cursor < version["cursor"] <= version["watermark"]
    previous, cursor = commit["hash"], version["cursor"]
    checkpoint = load(version["checkpoint"])
    assert checkpoint["sequence"] == str(cursor)
    assert json.loads(checkpoint["key"]) == [
        "formation:1", domain["source"], domain["epoch"], "aggregate-trade", "event",
        1, 1, domain["tickSize"], "agg:1:trev:ticks:12:8", "canonical", domain["anchorFrom"], None,
    ]
    if revision not in pins:
        continue
    name = pins[revision]
    pin = financial[name]
    page = capture(name)
    assert pin["cursor"] == cursor == page["sourceCut"]
    assert previous == pin["manifest"] == page["manifestHash"]
    assert page["domain"] == domain and page["revision"] == revision
    count = cursor - domain["firstId"] + 1
    assert count == pin["trades"]
    expected, cvd, quote_cvd = replay(raw[:count], domain, count)
    assert not version.get("blocks"), "This bounded trial has only inline segments"
    stored = []
    for segment in version["segments"]:
        packet = load(segment["object"])
        assert packet["product"] == receipt["product"] and packet["incarnation"] == receipt["incarnation"]
        assert packet["sourceCut"] == segment["sourceCut"] <= cursor
        assert segment["first"] == len(stored) and len(packet["rows"]) == segment["count"]
        stored.extend(packet["rows"])
        assert segment["last"] == len(stored) - 1
    assert len(stored) == pin["closed"] and page["rows"] == stored[-500:]
    assert page["forming"] == checkpoint["current"]
    if name == "formation":
        for bar, frame in zip(stored[-50:], capture("warm"), strict=True):
            assert json.loads(frame["id"]) == [domain["epoch"], domain["anchorFrom"], bar["id"]]
            assert all(frame[k] == v for k, v in bar.items() if k != "id")
    if checkpoint["current"]:
        stored.append(checkpoint["current"])
    totals = checkpoint["sourceTotals"]
    assert totals["trades"] == count
    assert Decimal(totals["delta"]) == cvd and Decimal(totals["quoteDelta"]) == quote_cvd
    for field in ("volume", "quoteVolume"):
        assert Decimal(totals[field]) == sum(row[field] for row in expected)
    for i, (bar, actual) in enumerate(zip(expected, stored, strict=True)):
        assert bar.keys() == actual.keys()
        for key, value in bar.items():
            field = actual[key]
            if isinstance(value, Decimal):
                assert isinstance(field, str)
                field = Decimal(field)
            assert type(value) is type(field) and value == field, (revision, i, key)
    print(f"Verified revision {revision}, {count} executions, {len(stored)} candles")
assert count == len(raw)
