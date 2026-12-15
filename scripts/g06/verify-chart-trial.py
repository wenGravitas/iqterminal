"""Verify an isolated G06b headed IQTerminal capture including its delayed page."""

import json
import runpy
import sys
from decimal import Decimal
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


def burst_rows(raw, speeds):
    assert speeds == [1, 4, 2, 4, 2, 1] and len(raw) == 664
    start = raw[0]["T"]
    stride = raw[-1]["l"] - raw[0]["f"] + 1
    rows = []
    for phase, speed in enumerate(speeds):
        for t in raw:
            rows.append(
                dict(
                    t,
                    a=t["a"] + phase * 664,
                    f=t["f"] + phase * stride,
                    l=t["l"] + phase * stride,
                    T=start + (t["T"] - raw[0]["T"]) // speed,
                )
            )
        start = rows[-1]["T"] + 100
    return rows


def burst_stats(d, callback):
    points = d["points"]
    start = d["seed"]
    admissions = d["admissions"]
    timings = d["timings"]
    appends = [(a, b) for kind, a, b in timings if kind == "append"]
    assert len(admissions) == len(appends) == len(d["commits"])
    pending = False
    handoffs = confirmed = depth = 0
    last = 0
    for kind, a, b in timings:
        assert last <= a <= b
        last = b
        if kind == "append":
            continue
        if kind == "reserve":
            assert not pending
            pending = True
            depth = 1
        else:
            assert pending and kind in ("confirm", "handoff")
            if confirmed:
                assert b <= d["acks"][confirmed - 1][1]
            confirmed += 1
            pending = kind == "handoff"
            if pending:
                assert d.get("handoff") and depth < 8
                depth += 1
                handoffs += 1
    assert not pending and confirmed == len(d["acks"]) + 1
    assert bool(handoffs) == d.get("handoff", False)
    first = points[0][0]
    wait = []
    write = []
    blocking = []
    late = []
    forced = []
    i = 0
    for (cut, admit, begin), (a, b) in zip(admissions, appends, strict=True):
        assert first + i <= cut <= points[-1][0] and admit <= begin <= a <= b
        while i <= cut - first:
            key, due, durable, _ = points[i]
            assert due <= admit and b <= durable
            if i >= start:
                wait.append(admit - due)
                write.append(durable - begin)
                if admit - due >= 20:
                    blocking.append(
                        sum(
                            max(0, min(admit, y) - max(due, x))
                            for kind, x, y in timings
                            if kind != "append"
                        )
                    )
                if i % 664 == 301:
                    forced.append(callback[i - start])
                if callback[i - start] >= 100:
                    late.append(
                        "durable"
                        if durable - due >= 100
                        else "resume"
                        if any(
                            due <= c and durable >= r
                            for r, c in zip(d["disconnects"], d["connections"][1:])
                        )
                        else "delivery"
                    )
            i += 1
    assert i == len(points)
    delays = [c - r for c, r in zip(d["connections"][1:], d["disconnects"], strict=True)]
    phases = []
    for k, speed in enumerate(d["speeds"]):
        lo = max(0, k * 664 - start)
        hi = (k + 1) * 664 - start
        phases.append(
            dict(
                speed=speed,
                rows=hi - lo,
                callback=distribution(callback[lo:hi]),
                under100=sum(n < 100 for n in callback[lo:hi]),
            )
        )
    diagnostics = {}
    if "writer" in d:
        assert type(d["writer"]) is bool and not (d["writer"] and d["handoff"])
        gaps = []
        previous = 0
        for a, b in d["loop"]:
            assert previous <= a and b - a >= 9.999
            gaps.append(b - a)
            previous = b
        # Per batch, excluding the bootstrap. Queue time includes IPC,
        # validation and waiting behind another FULL transaction.
        batches = list(zip(admissions[1:], appends[1:], strict=True))
        # The first stream frame covering each execution can be skipped
        # on reconnect. This measures frame availability, not socket receipt.
        index = 0
        ready, remaining = [], []
        for delay, (key, due, durable, _) in zip(callback, points[start:], strict=True):
            while d["wire"][index][0] < key:
                index += 1
            at = d["wire"][index][1]
            ready.append(at - durable)
            remaining.append(due + delay - at)
        diagnostics = dict(
            acknowledgementToFrame=distribution(ready),
            frameToCallback=distribution(remaining),
            writer=d["writer"],
            timerGapsAtLeast10=len(gaps),
            maxTimerGapMs=round(max(gaps, default=0), 2),
            beforeTransaction=distribution(a - begin for (_, _, begin), (a, _) in batches),
            transaction=distribution(b - a for _, (a, b) in batches),
            acknowledgement=distribution(
                points[cut - first][2] - b for (cut, _, _), (_, b) in batches
            ),
            afterAcknowledgement=distribution(
                delay - (durable - due)
                for delay, (_, due, durable, _) in zip(callback, points[start:], strict=True)
            ),
        )
    return dict(
        **diagnostics,
        elapsedMs=points[-1][1] - points[start][1],
        batches=len(appends) - 1,
        admissionWait=distribution(wait),
        append=distribution(write),
        sqlWrites=len(d["acks"]),
        jointCommits=handoffs,
        mirrorTxn=distribution(y - x for kind, x, y in timings if kind != "append"),
        waitsAtLeast20=len(blocking),
        mirrorOverlapMs=sum(blocking),
        longWaitMs=sum(x for x in wait if x >= 20),
        peakLagUpperBound=max(
            key - max([first + start - 1] + [c for c, t in d["acks"] if t < at])
            for key, _, at, _ in points[start:]
        ),
        lateByStage={k: late.count(k) for k in ["durable", "resume", "delivery"]},
        reopensMs=delays,
        triggerCallbacksMs=forced,
        phases=phases,
    )


def live_stats(raw, d, callback):
    start = d["start"]
    points = d["points"]
    # Preserve the entire sample and separately report the bootstrap backlog.
    warm = [
        lag for row, lag in zip(raw[d["seed"] :], callback, strict=True) if row["received"] >= start
    ]
    assert warm
    calls = list(zip(points[-len(warm) :], warm, strict=True))
    wait = []
    append = []
    prev = raw[0]["a"] - 1
    for cut, admit, begin in d["admissions"]:
        assert prev < cut <= raw[-1]["a"]
        for i in range(prev + 1 - raw[0]["a"], cut + 1 - raw[0]["a"]):
            _, due, durable, _ = points[i]
            assert due <= admit <= begin <= durable
            if due >= start:
                wait.append(admit - due)
                append.append(durable - begin)
        prev = cut
    assert prev == raw[-1]["a"] and len(wait) == len(warm)
    return dict(
        steadyAdmission=distribution(wait),
        steadyAppend=distribution(append),
        steadyLateAtCommit=sum(p[2] - p[1] >= 100 for p, _ in calls),
        steadyDelayedAfterCommit=sum(p[2] - p[1] < 100 <= n for p, n in calls),
        bootstrapBacklog=len(callback) - len(warm),
        peakLagUpperBound=max(
            key - max([points[d["seed"] - 1][0]] + [c for c, t in d["acks"] if t < at])
            for key, _, at, _ in points[d["seed"] :]
        ),
        sqlWrites=len(d["acks"]),
        firstId=raw[0]["a"],
        lastId=raw[-1]["a"],
        firstReceipt=raw[0]["received"],
        durationMs=raw[-1]["received"] - raw[0]["received"],
        steadyRows=len(warm),
        steadyCallback=distribution(warm),
        steadyUnder100=sum(t < 100 for t in warm),
        eventToHost=distribution(row["received"] - row["E"] for row in raw),
        hostToDurable=distribution(p[2] - p[1] for p in points if p[1] >= start),
        totals=d["wire"][-1][2]["origin"]["totals"],
    )


def verify(raw, d, control=False):
    seed = d["seed"]
    live = d.get("live", False)
    if live:
        assert not control and "speeds" not in d and 1 <= seed <= 1000 and seed < len(raw) <= 6000
    else:
        assert seed == 58
    burst = "speeds" in d
    epoch = base["fixture"]
    if burst:
        raw = burst_rows(raw, d["speeds"])
        epoch = sha256(("burst-v1:" + epoch).encode()).hexdigest()
    if live:
        first_hash = sha256(json.dumps(raw[0], separators=(",", ":")).encode()).hexdigest()
        epoch = sha256(("shadow-v1:" + first_hash).encode()).hexdigest()
        assert epoch == d["epoch"]
    oracle, domain, cuts = base["check_inputs"](raw, d, seed, len(raw), live)
    first, anchor = domain["firstId"], domain["anchorFrom"]
    last = first + len(raw) - 1
    # Retain only the changing member per execution. Previous closed bars
    # cannot change, so prefix checks remain linear in the input plus output.
    tails = []
    final = base["replay"](oracle, domain, len(raw), observe=lambda i, bar: tails.append(bar))[0]

    def bars(cut):
        assert first + seed - 1 <= cut <= last
        tail = tails[cut - first]
        return final[: tail["ordinal"]] + [tail]

    for b, w in zip(d["bars"], bars(last), strict=True):
        check_bar(b, w)

    def verify_frame(frame, expected):
        for b, w in zip(frame["candles"], expected, strict=True):
            actual = dict(b)
            assert actual.pop("firstSequence") == w["firstExecution"].split(":")[-1]
            assert json.loads(actual["id"]) == [epoch, anchor, w["id"]]
            actual["id"] = w["id"]
            for key in ["ordinal", "cumulativeDelta", "cumulativeQuoteDelta"]:
                actual[key] = actual.pop("origin" + key[0].upper() + key[1:])
            check_bar(actual, w)

    previous = first - 1
    for cut, at, frame in d["wire"]:
        assert cut >= previous and cut in cuts.values() and frame["progress"]["cursor"] == cut
        assert at >= d["points"][cut - first][2]
        assert frame["epoch"] == epoch
        total = frame["origin"]["totals"]
        prefix = bars(cut)
        assert total["trades"] == cut - first + 1
        for field in ("volume", "quoteVolume", "delta", "quoteDelta"):
            assert Decimal(total[field]) == sum(b[field] for b in prefix)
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
    drops = d["disconnects"] if burst else [d["reconnect"]]
    assert len(drops) == (6 if burst else 1)
    assert previous == last and len(d["connections"]) == len(drops) + 1
    for k, drop in enumerate(drops):
        assert d["connections"][k] < drop <= d["connections"][k + 1]
    sql = first + seed - 1
    for cut, at in d["acks"]:
        assert sql < cut <= last and at >= d["points"][cut - first][2]
        sql = cut
    assert sql == last
    assert len(bars(first + seed - 1)) >= 4
    page_boundary = int(final[3]["firstExecution"].split(":")[-1])
    pages = []
    for h in d["history"]:
        boundary = int(h["before"].split(":")[-1])
        assert boundary in (first, page_boundary) and h["pin"] >= first + seed - 1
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
            if any(drop <= due < d["connections"][k + 1] for k, drop in enumerate(drops)):
                disconnected.append(following - due)
            draw.append(at - due)
            callback.append(following - due)
            if page["begin"] <= due <= following < page["end"]:
                held.append(following - due)
        previous = cut
    assert previous == last and len(callback) == len(raw) - seed and held
    assert control or joined is not None
    assert disconnected or burst or live
    return dict(
        **(live_stats(raw, d, callback) if live else {}),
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
        **(
            burst_stats(d, callback)
            if burst
            else {"reconnectMs": d["connections"][1] - d["reconnect"]}
        ),
        delayedPages=len(pages),
        firstPageMs=page["end"] - page["begin"],
        firstAdvanceWithHistoryMs=joined - page["end"] if joined else None,
        finalBars=len(d["frames"][-1][3]),
        expectedBars=len(bars(last)),
    )


if __name__ == "__main__":
    root = Path(sys.argv[1])
    payload = (root / "input.json").read_bytes()
    live = sys.argv[2:] == ["--live"]
    if not live:
        assert sha256(payload).hexdigest() == base["fixture"]
    data = (root / "chart.json").read_bytes()
    assert json.loads(data).get("live", False) == live
    print(
        json.dumps(
            dict(
                sha256=sha256(data).hexdigest(),
                **({"inputSha256": sha256(payload).hexdigest()} if live else {}),
                **verify(json.loads(payload), json.loads(data), sys.argv[2:] == ["--control"]),
            )
        )
    )
