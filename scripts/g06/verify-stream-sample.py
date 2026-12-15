"""Reconcile private decoded G06 snapshot rows against Binance aggTrades JSON.

Run with two local filenames. Never fetch data or read the database here.
The sample can start inside a certified origin, so only check cumulative
differences whose preceding closed candle is also present.
"""
from decimal import Decimal as D, getcontext
from pathlib import Path
import hashlib
import json
import sys

if not __debug__ or len(sys.argv) != 3:
    raise SystemExit("Run without -O and pass SNAPSHOT_JSON AGGTRADES_JSON")
getcontext().prec = 80
source = "binance:perpetual:BTCUSDT:agg:"
inputs = [Path(p).read_bytes() for p in sys.argv[1:]]
candles, raw = map(json.loads, inputs)
assert len(candles) == 50 and len(set(b["id"] for b in candles)) == 50
assert 1 <= len(raw) <= 1000
i = 0
for j, bar in enumerate(candles):
    first = raw[i]["a"]
    assert bar["firstExecution"] == source + str(first)
    assert bar["closed"] is True and bar["trades"] > 0
    rows = raw[i:i + bar["trades"]]
    last = first + bar["trades"] - 1
    assert bar["lastExecution"] == source + str(last)
    assert [r["a"] for r in rows] == list(range(first, last + 1))
    assert rows[0]["T"] == bar["openTimeMs"] and rows[-1]["T"] == bar["closeTimeMs"]
    prices = [D(r["p"]) for r in rows]
    assert [D(bar[k]) for k in ("open", "high", "low", "close")] == [
        prices[0], max(prices), min(prices), prices[-1]
    ]
    for quote in (False, True):
        volumes = [D(r["q"]) * (D(r["p"]) if quote else 1) for r in rows]
        deltas = [D(0)]
        for row, volume in zip(rows, volumes, strict=True):
            assert type(row["m"]) is bool and volume > 0
            deltas.append(deltas[-1] + (-volume if row["m"] else volume))
        suffix = "QuoteDelta" if quote else "Delta"
        assert sum(volumes) == D(bar["quoteVolume" if quote else "volume"])
        assert deltas[-1] == D(bar["quoteDelta" if quote else "delta"])
        assert min(deltas) == D(bar["min" + suffix]) and max(deltas) == D(bar["max" + suffix])
        key = "originCumulative" + suffix
        if j:
            assert D(bar[key]) - D(candles[j - 1][key]) == deltas[-1]
    i += len(rows)
assert all(row["a"] == raw[0]["a"] + n for n, row in enumerate(raw))
assert i == len(raw) == raw[-1]["a"] - raw[0]["a"] + 1
print(json.dumps(dict(candles=len(candles), executions=i, first=raw[0]["a"], last=raw[-1]["a"],
                      sha256=[hashlib.sha256(data).hexdigest() for data in inputs])))
