"""Verify an isolated G06b headed IQTerminal capture including its delayed page."""

import json
import runpy
import sys
from decimal import Decimal
from functools import lru_cache
from hashlib import sha256
from pathlib import Path

base = runpy.run_path(str(Path(__file__).with_name("verify-durable-live.py")))
distribution = base["distribution"]


def check_bar(bar, wanted):
    assert bar.keys() == wanted.keys()
    for key, value in wanted.items():
        got = bar[key]
        if isinstance(value, Decimal):
            assert isinstance(got, str)
            got = Decimal(got)
        assert type(value) is type(got) and value == got, (key, value, got)


def verify(raw, d, control=False):
    seed = d["seed"]
    assert seed == 58
    oracle, domain, cuts = base["check_inputs"](raw, d, seed)
    first, anchor = domain["firstId"], domain["anchorFrom"]
    last = first + len(raw) - 1

    @lru_cache(maxsize=664)
    def bars(cut):
        n = cut - first + 1
        assert seed <= n <= len(raw)
        return base["replay"](oracle[:n], domain, n)[0]

    for b, w in zip(d["bars"], bars(last), strict=True):
        check_bar(b, w)

    def verify_frame(frame, expected):
        for b, w in zip(frame["candles"], expected, strict=True):
            actual = dict(b)
            assert actual.pop("firstSequence") == w["firstExecution"].split(":")[-1]
            assert json.loads(actual["id"]) == [base["fixture"], anchor, w["id"]]
            actual["id"] = w["id"]
            for key in ["ordinal", "cumulativeDelta", "cumulativeQuoteDelta"]:
                actual[key] = actual.pop("origin" + key[0].upper() + key[1:])
            check_bar(actual, w)

    previous = first - 1
    for cut, at, frame in d["wire"]:
        assert cut >= previous and cut in cuts.values() and frame["progress"]["cursor"] == cut
        assert at >= d["points"][cut - first][2]
        assert frame["mode"] == ("snapshot" if previous < first else "patch")
        verify_frame(
            frame,
            [
                b
                for b in bars(cut)[3:]
                if int(b["lastExecution"].split(":")[-1]) > previous or not b["closed"]
            ],
        )
        previous = cut
    assert (
        previous == last
        and len(d["connections"]) == 2
        and d["connections"][0] < d["reconnect"] <= d["connections"][1]
    )
    sql = first + seed - 1
    for cut, at in d["acks"]:
        assert sql < cut <= last and at >= d["points"][cut - first][2]
        sql = cut
    assert sql == last
    pages = []
    for h in d["history"]:
        boundary = int(h["before"].split(":")[-1])
        assert boundary in (first, first + 45) and h["pin"] >= first + seed - 1
        verify_frame(h["frame"], bars(h["pin"])[:3] if boundary > first else [])
        if boundary > first and not h["cancelled"]:
            pages.append(h)
    assert pages and pages[0]["end"] - pages[0]["begin"] >= 5500
    page = pages[0]
    previous = first - 1
    draw, callback, held = [], [], []
    joined = None
    disconnected = []
    for cut, at, following, rows, focused, viewport, right in d["frames"]:
        assert focused and viewport["from"] <= right <= viewport["to"], (cut, viewport, right)
        assert previous < cut <= last and cut in cuts.values() and at <= following
        if rows[0][-2] == oracle[0]["executionId"] and joined is None:
            joined = at
            assert joined >= page["end"]
        expected = bars(cut)[0 if joined else 3 :]
        for row, b in zip(rows, expected, strict=True):
            assert row == [
                b["openTimeMs"],
                b["closeTimeMs"],
                *[float(b[k]) for k in ("open", "high", "low", "close", "volume")],
                b["closed"],
                b["firstExecution"],
                b["lastExecution"],
            ], (cut, row)
        for key, due, durable, _ in d["points"][max(seed, previous - first + 1) : cut - first + 1]:
            assert due <= durable <= at
            if d["reconnect"] <= due < d["connections"][1]:
                disconnected.append(following - due)
            draw.append(at - due)
            callback.append(following - due)
            if page["begin"] <= due <= following < page["end"]:
                held.append(following - due)
        previous = cut
    assert previous == last and len(callback) == 606 and held
    assert control or joined is not None
    assert disconnected
    return dict(
        seedRows=seed,
        liveRows=len(callback),
        frames=len(d["frames"]),
        wireFrames=len(d["wire"]),
        firstCallbackMs=d["frames"][0][2] - d["began"],
        durable=distribution(p[2] - p[1] for p in d["points"][seed:]),
        draw=distribution(draw),
        callback=distribution(callback),
        under100=sum(n < 100 for n in callback),
        callbacksDuringDelay=len(held),
        duringDelay=distribution(held),
        duringDisconnectMs=disconnected,
        reconnectMs=d["connections"][1] - d["reconnect"],
        delayedPages=len(pages),
        firstPageMs=page["end"] - page["begin"],
        firstAdvanceWithHistoryMs=joined - page["end"] if joined else None,
        finalBars=len(d["frames"][-1][3]),
        expectedBars=len(bars(last)),
    )


if __name__ == "__main__":
    root = Path(sys.argv[1])
    payload = (root / "input.json").read_bytes()
    assert sha256(payload).hexdigest() == base["fixture"]
    data = (root / "chart.json").read_bytes()
    print(
        json.dumps(
            dict(
                sha256=sha256(data).hexdigest(),
                **verify(json.loads(payload), json.loads(data), sys.argv[2:] == ["--control"]),
            )
        )
    )
