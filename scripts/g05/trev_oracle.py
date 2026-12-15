"""Independent whole-execution Binance perpetual 12/8 reducer for G05 and G06."""
import json
from decimal import Decimal


def replay(executions, domain, count, *, observe=None):
    source = "binance:perpetual:BTCUSDT"
    spec = "agg:1:trev:ticks:12:8"
    assert domain["source"] == source and domain["tickSize"] == "0.1" and count > 0
    # Only raw executions drive the independent reducer. In particular, never
    # use a stored bar's endpoints to select members or reset the direction.
    bars = []
    current = None
    direction = 0
    cvd = quote_cvd = Decimal(0)
    time = domain["anchorFrom"]
    for i, row in enumerate(executions):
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
        if observe is not None:
            observe(i, bars[-1].copy())

    assert i + 1 == count
    return bars, cvd, quote_cvd
