"""Recompute G06b distributions and every frame from the pinned private fixture."""

from decimal import Decimal, getcontext
from hashlib import sha256
import json
from math import ceil, isfinite
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "g05"))
from trev_oracle import replay

if not __debug__:
    raise RuntimeError("Python assertions required")
getcontext().prec = 60
source = "binance:perpetual:BTCUSDT"
fixture = "a0365ade7b1f579249aabf32bafd941cbae4c89d87ddefd42c1bdc8b9569461e"


def distribution(values):
    xs = sorted(values)
    assert xs and all(isfinite(x) and x >= 0 for x in xs)
    return [round(xs[ceil(q * len(xs)) - 1], 2) for q in (0.5, 0.95, 0.99, 1)]


def check_inputs(raw, data, seed=0, count=664, live=False):
    rows, points = data["inputs"], data["points"]
    first, start = raw[0]["a"], rows[0]["timeMs"]
    assert len(raw) == len(rows) == len(points) == count
    domain = dict(source=source, tickSize="0.1", firstId=first, anchorFrom=start)
    oracle = []
    cuts = {}
    for i, (trade, row, point) in enumerate(zip(raw, rows, points)):
        price, qty = Decimal(trade["p"]), Decimal(trade["q"])
        due = start + trade["T"] - raw[0]["T"]
        if seed and i >= seed:
            due = data["start"] + trade["T"] - raw[seed]["T"]
        event = time = due
        if live:
            assert trade["s"] == "BTCUSDT" and trade["e"] == "aggTrade" and type(trade["m"]) is bool
            time, event, due = trade["T"], trade["E"], trade["received"]
            assert 0 < time <= event and (not i or due >= raw[i - 1]["received"])
        key = first + i
        assert trade["a"] == key
        assert row == dict(
            id=key,
            timeMs=time,
            eventTimeMs=event,
            receivedAtMs=due,
            price=f"{price:.8f}",
            quantity=f"{qty:.8f}",
            quoteNotional=f"{price * qty:.16f}",
            side="sell" if trade["m"] else "buy",
            firstTradeId=trade["f"],
            lastTradeId=trade["l"],
            source="websocket",
            executionId=f"{source}:agg:{key}",
            venue="binance",
            market="perpetual",
            nativeSymbol="BTCUSDT",
            granularity="aggregate-trade",
        )
        oracle.append(dict(row, id=str(key)))
        assert point[:2] == [key, due] and due <= point[2] <= point[3]
        if i:
            assert points[i - 1][3] <= point[3]
        cuts[tuple(point[2:])] = key
    assert len(cuts) == len(data["commits"])
    return oracle, domain, cuts


def verify(raw, data, mode):
    rows, points, frames = (data[key] for key in ("inputs", "points", "frames"))
    oracle, domain, cuts = check_inputs(raw, data)
    first, start = domain["firstId"], domain["anchorFrom"]
    previous = first - 1
    last_draw = last_following = start
    draw, callback = [], []
    for cut, painted, following, bars in frames:
        assert previous < cut <= raw[-1]["a"] and cut in cuts.values()
        assert painted >= last_draw and following >= last_following
        last_draw, last_following = painted, following
        n = cut - first + 1
        expected, _, _ = replay(oracle[:n], domain, n)
        assert len(bars) == len(expected)
        for actual, wanted in zip(bars, expected):
            assert actual.keys() == wanted.keys()
            for field, value in wanted.items():
                got = actual[field]
                if isinstance(value, Decimal):
                    assert isinstance(got, str)
                    got = Decimal(got)
                assert type(got) is type(value) and got == value, (cut, field)
        for _, due, _, sent in points[previous - first + 1 : n]:
            assert sent <= painted <= following
            draw.append(painted - due)
            callback.append(following - due)
        previous = cut
    assert previous == raw[-1]["a"] and frames[-1][3] == data["bars"]
    result = dict(
        rows=len(rows),
        batches=len(cuts),
        frames=len(frames),
        bars=len(data["bars"]),
        batchCommit=distribution(data["commits"]),
        durable=distribution(p[2] - p[1] for p in points),
        sent=distribution(p[3] - p[1] for p in points),
        draw=distribution(draw),
        callback=distribution(callback),
        callbackUnder100=sum(x < 100 for x in callback),
    )
    acks = data["acknowledgements"]
    if mode == "mirror":
        assert len(acks) == len(data["mirrorMs"]) and acks[0][1] >= start + 1500
        previous = first - 1
        history = []
        last_ack = start
        for cut, ack in acks:
            assert previous < cut <= raw[-1]["a"] and ack >= points[cut - first][2]
            assert ack >= last_ack and cut - previous <= 1000
            last_ack = ack
            history.extend(ack - p[1] for p in points[previous - first + 1 : cut - first + 1])
            previous = cut
        assert previous == raw[-1]["a"]
        early = max(f[0] for f in frames if f[2] < acks[0][1]) - first + 1
        peak = max(
            key - max([first - 1] + [c for c, at in acks if at < durable])
            for key, _, durable, _ in points
        )
        assert 0 < early <= peak <= 2000
        result.update(
            history=distribution(history),
            mirrorWrites=len(acks),
            mirrorBatch=distribution(data["mirrorMs"]),
            callbackBeforeFirstAck=early,
            peakLagRowsUpperBound=peak,
            drainAfterLastSend=acks[-1][1] - points[-1][3],
        )
    else:
        assert not acks and not data["mirrorMs"]
    return result


if __name__ == "__main__":
    root = Path(sys.argv[1])
    payload = (root / "input.json").read_bytes()
    assert sha256(payload).hexdigest() == fixture
    report = dict(inputSha256=fixture, cadenceMs=10, quantiles=["p50", "p95", "p99", "max"])
    for mode in ("mirror", "journal", "inline"):
        content = (root / (mode + ".json")).read_bytes()
        report[mode] = dict(
            sha256=sha256(content).hexdigest(),
            **verify(json.loads(payload), json.loads(content), mode),
        )
    print(json.dumps(report, indent=2))
