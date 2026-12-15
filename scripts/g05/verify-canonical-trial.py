"""Offline cross-check of the approved 12/8 trial against the committed receipt."""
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
receipt = json.loads((results / "g05-canonical-trial.json").read_bytes())
a, b = receipt["create"], receipt["reopen"]
for key in ("domain", "product", "incarnation", "revision", "cursor", "head",
            "manifest", "available", "gaps", "hash", "sourceHash"):
    assert a[key] == b[key], key
assert a["process"] != b["process"] and len(a["sqlMs"]) == 2 and not b["sqlMs"]
store = root / "products" / ("formation-v1-" + a["product"])


def verified(path, digest, size=None):
    raw = path.read_bytes()
    assert size is None or len(raw) == size
    assert hashlib.sha256(raw).hexdigest() == digest, path.name
    return json.loads(raw)


def load(ref):
    return verified(store / ("object-" + ref["hash"]), ref["hash"], ref["bytes"])


commit = json.loads((store / "commit-1").read_bytes())
assert commit["hash"] == a["manifest"]
manifest = load(commit)
for key in ("product", "incarnation", "cursor", "revision"):
    assert manifest[key] == a[key]
assert manifest["watermark"] == a["head"]
checkpoint = load(manifest["checkpoint"])
stored = []
for segment in manifest["segments"]:
    page = load(segment["object"])
    assert page["product"] == a["product"] and page["incarnation"] == a["incarnation"]
    assert page["sourceCut"] == segment["sourceCut"] == a["cursor"]
    assert len(page["rows"]) == segment["count"]
    stored.extend(page["rows"])
assert len(stored) == a["closed"]
assert bool(checkpoint["current"]) == a["forming"]
if checkpoint["current"]:
    stored.append(checkpoint["current"])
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
rows = verified(root / "raw.json", a["sourceHash"])
assert len(rows) == receipt["records"] == 2000
assert domain["firstId"] == manifest["firstId"] == a["cursor"] - 1999

# Only raw executions drive the independent reducer. In particular, never
# use a stored bar's endpoints to select members or reset the direction.
bars = []
current = None
direction = 0
cvd = quote_cvd = Decimal(0)
time = domain["anchorFrom"]
for i, row in enumerate(rows):
    assert int(row["id"]) == domain["firstId"] + i
    assert int(row["timeMs"]) >= time
    time = int(row["timeMs"])
    price, qty, value = (Decimal(row[k]) for k in ("price", "quantity", "quoteNotional"))
    assert value == price * qty and qty > 0 and price > 0
    side = {"buy": 1, "sell": -1}[row["side"]]
    execution = source + ":agg:" + row["id"]
    if current is None:
        current = dict(
            id=json.dumps([source, spec, execution], separators=(",", ":")),
            ordinal=len(bars), openTimeMs=time, bucketEndMs=None,
            open=price, high=price, low=price, trades=0, firstExecution=execution, closed=False,
            volume=Decimal(0), quoteVolume=Decimal(0), delta=Decimal(0), quoteDelta=Decimal(0),
            minDelta=Decimal(0), maxDelta=Decimal(0), minQuoteDelta=Decimal(0), maxQuoteDelta=Decimal(0),
        )
        bars.append(current)
    cvd += side * qty
    quote_cvd += side * value
    current.update(close=price, low=min(price, current["low"]), high=max(price, current["high"]),
                   lastExecution=execution, closeTimeMs=time, cumulativeDelta=cvd, cumulativeQuoteDelta=quote_cvd)
    current["trades"] += 1
    current["volume"] += qty
    current["quoteVolume"] += value
    current["delta"] += side * qty
    current["quoteDelta"] += side * value
    for suffix, key in (("Delta", "delta"), ("QuoteDelta", "quoteDelta")):
        current["max" + suffix] = max(current["max" + suffix], current[key])
        current["min" + suffix] = min(current["min" + suffix], current[key])
    move = price - current["open"]
    if not direction and move:
        direction = 1 if move > 0 else -1
    if direction * move >= Decimal("1.2") or direction * move <= Decimal("-0.8"):
        direction = 1 if move > 0 else -1
        current["closed"] = True
        current = None

for i, (expected, actual) in enumerate(zip(bars, stored, strict=True)):
    assert expected.keys() == actual.keys()
    for key, value in expected.items():
        field = actual[key]
        if isinstance(value, Decimal):
            assert isinstance(field, str)
            field = Decimal(field)
        assert type(value) is type(field) and value == field, (i, key)
print(f"Verified {len(rows)} executions, {len(bars)} candles, {len(bars[0])} fields per candle")
