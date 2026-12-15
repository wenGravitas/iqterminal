"""Offline cross-check of the approved 12/8 trial against the committed receipt."""
from trev_oracle import replay
import gzip
import hashlib
import json
import sys
from decimal import Decimal, getcontext
from pathlib import Path

if not __debug__:
    raise SystemExit("Run without Python optimization to enable assertions")
getcontext().prec = 80
root = Path(sys.argv[1])
results = Path(__file__).resolve().parents[2] / "docs/production-charting-review-r1/results"
canary = sys.argv[2:] == ["--canary"]
wide = canary or sys.argv[2:] == ["--wide"]
if sys.argv[2:] and not wide:
    raise SystemExit("Expected TRIAL_ROOT [--wide | --canary]")
name = "g05-wide-trial.json" if wide else "g05-canonical-trial.json"
if canary:
    name = "g05-private-canary.json"
receipt = json.loads((results / name).read_bytes())
a, b = receipt["create"], receipt["reopen"]
for key in ("domain", "product", "incarnation", "revision", "cursor", "head",
            "manifest", "hash", "sourceHash", "closed", "forming"):
    assert a[key] == b[key], key
assert a["process"] != b["process"] and not b["sqlMs"]
if canary:
    seed = json.loads((results / "g05-wide-trial.json").read_bytes())["create"]
    assert a["cursor"] == seed["cursor"] + 78000 and a["domain"] == seed["domain"]
    assert len(a["sqlMs"]) == 39 and receipt["records"] == 598000
    assert list(map(int, (root / "queries").read_text().split())) == [261, *range(261, 300)]
elif wide:
    assert len(a["sqlMs"]) == 261 and receipt["records"] == 520000
else:
    assert len(a["sqlMs"]) == 2 and receipt["records"] == 2000
    assert a["available"] == b["available"] and a["gaps"] == b["gaps"]
store = root / "products" / ("formation-v1-" + a["product"])


def verified(path, digest, size=None):
    raw = path.read_bytes()
    assert size is None or len(raw) == size
    assert hashlib.sha256(raw).hexdigest() == digest, path.name
    return json.loads(raw)


def load(ref):
    return verified(store / ("object-" + ref["hash"]), ref["hash"], ref["bytes"])


previous = None
for revision in range(1, a["revision"] + 1):
    commit = json.loads((store / f"commit-{revision}").read_bytes())
    version = load(commit)
    assert version["previous"] == previous and version["revision"] == revision
    assert version["product"] == a["product"] and version["incarnation"] == a["incarnation"]
    if wide:
        assert version["cursor"] == a["domain"]["firstId"] + min(receipt["records"], 8000 * revision) - 1
        assert load(version["checkpoint"])["sequence"] == str(version["cursor"])
    if canary and revision == 65:
        assert commit["hash"] == seed["manifest"]
    previous = commit["hash"]
assert commit["hash"] == a["manifest"]
manifest = load(commit)
for key in ("product", "incarnation", "cursor", "revision"):
    assert manifest[key] == a[key]
assert manifest["watermark"] == a["head"]
checkpoint = load(manifest["checkpoint"])
stored = []
segments = []
for ref in manifest.get("blocks", []):
    block = load(ref["object"])
    assert block["product"] == a["product"] and block["incarnation"] == a["incarnation"]
    assert len(block["segments"]) == 128
    assert block["segments"][0]["first"] == ref["first"]
    assert block["segments"][-1]["last"] == ref["last"]
    segments.extend(block["segments"])
segments.extend(manifest["segments"])
for segment in segments:
    page = load(segment["object"])
    assert page["product"] == a["product"] and page["incarnation"] == a["incarnation"]
    assert page["sourceCut"] == segment["sourceCut"] <= a["cursor"]
    assert segment["first"] == len(stored) and segment["last"] == len(stored) + segment["count"] - 1
    assert len(page["rows"]) == segment["count"]
    stored.extend(page["rows"])
assert len(stored) == a["closed"]
assert bool(checkpoint["current"]) == a["forming"]
if checkpoint["current"]:
    stored.append(checkpoint["current"])
if wide:
    assert a["revision"] == (75 if canary else 65) and len(manifest["blocks"]) == 1
    assert len(manifest["segments"]) == (receipt["storage"]["inline"] if canary else 3)
    assert a["firstTime"] == stored[0]["openTimeMs"]
    assert a["lastTime"] == stored[-1]["closeTimeMs"]
    digest = hashlib.sha256()
    for bar in stored:
        digest.update((json.dumps(bar, separators=(",", ":")) + "\n").encode())
    assert digest.hexdigest() == a["hash"]
else:
    for name in ("create", "reopen"):
        assert stored == verified(root / (name + "-bars.json"), a["hash"])

domain = a["domain"]
source = "binance:perpetual:BTCUSDT"
spec = "agg:1:trev:ticks:12:8"
assert domain["source"] == source and domain["tickSize"] == "0.1"
assert json.loads(checkpoint["key"]) == [
    "formation:1", source, domain["epoch"], "aggregate-trade", "event",
    1, 1, "0.1", spec, "canonical", domain["anchorFrom"], None,
]

def executions():
    if not wide:
        yield from verified(root / "raw.json", a["sourceHash"])
        return
    digest = hashlib.sha256()
    for n in range(1, count // 2000 + 1):
        directory = root.parent / "wide" if canary and n <= 260 else root
        raw = gzip.decompress((directory / f"r{n}.gz").read_bytes())
        digest.update(raw)
        rows = json.loads(raw)
        assert len(rows) == 2000
        yield from rows
    assert digest.hexdigest() == a["sourceHash"]


count = receipt["records"]
assert domain["firstId"] == manifest["firstId"] == a["cursor"] - count + 1

bars, cvd, quote_cvd = replay(executions(), domain, count)
if wide:
    totals = receipt["sourceTotals"]
    assert totals == checkpoint["sourceTotals"]
    assert totals["trades"] == count
    assert Decimal(totals["volume"]) == sum(bar["volume"] for bar in bars)
    assert Decimal(totals["quoteVolume"]) == sum(bar["quoteVolume"] for bar in bars)
    assert Decimal(totals["delta"]) == cvd and Decimal(totals["quoteDelta"]) == quote_cvd
for i, (expected, actual) in enumerate(zip(bars, stored, strict=True)):
    assert expected.keys() == actual.keys()
    for key, value in expected.items():
        field = actual[key]
        if isinstance(value, Decimal):
            assert isinstance(field, str)
            field = Decimal(field)
        assert type(value) is type(field) and value == field, (i, key)
print(f"Verified {count} executions, {len(bars)} candles, {len(bars[0])} fields per candle")
