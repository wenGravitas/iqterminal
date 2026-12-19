# G08v decision request — native Binance REST candle finality

Approved and deployed on private Binance perpetual staging in G08w. See the [implementation record](08-incremental-frontend-work.md#g08w-native-candle-finality-and-shared-reads-19-december-2026) and [acceptance evidence](g08w-evidence.json). The following notes describe the pre-deployment decision.

On 19 December 2026 near 09:40 UTC, two overlapping five-minute GETs on the unchanged private perpetual G08t collector returned different values for the same 09:35 UTC bucket (1797672900000). Both claimed it was closed. The comparison stopped on the mismatch. A later independent read at 09:40:22 gave another volume. The exact upstream capture instants are unknown.

| Observation | Close | Base volume | Quote volume |
|---|---:|---:|---:|
| First | 47041.4 | 433.672 | 20394613.2468 |
| Second | 47038.5 | 425.591 | 20014493.6467 |
| Later | 47041.4 | 435.402 | 20475994.7761 |

Open 46978.2, high 47087.9 and low 46975.5 agreed. These are endpoint observations. They do not establish which response a chart displayed. The later value is not independent exchange certification.

The v1 native endpoint in server revision `708d4577` sets closed from the local time after the HTTP read and JSON decoding. Time can cross the boundary while the read is in flight. The response has no final flag or venue snapshot cursor. The native WebSocket carries an explicit closed flag. Sharing a stale read across rollover could distribute the same incorrect finality to multiple clients.

**Proposed** — Partition in-flight and completed keys at interval rollover and again after the existing two-second cache lifetime. Classify using actual HTTP dispatch time after FIFO and pacing. During that guard period or for a read dispatched before close, require exact agreement with a final native stream observation including base and quote volume before marking the REST bar closed. Never substitute stream values into REST, synthesize volume, change bar assignment or rewrite historical storage. The existing stream and future native reads can confirm provisional values. A client with no stream confirmation can temporarily show partial coverage. Two seconds is a bounded precaution, not proof of venue finality beyond that time.

**Alternatives** — A key change alone isolates requests but leaves the original false finality possible. Always issuing another REST call adds queue pressure and still lacks an exchange final flag. Requiring a retained native stream proof for all history would change source authority and is outside this trial.

No database migration or historical repair. Validate with the observed mismatch, synthetic dispatch and boundary clocks, exact and differing stream values, controlled staging rollover, client history tests and protected map checks. Roll back by restoring the previous image as the sole writer under continuity checks.

## Revised decision after one-minute controls

**Do not rely on two seconds.** [Observed responses](g08v-evidence.json) supersede the time-only part of the proposal. Using the unchanged collector on private HTTPS, compare each 1m candle at rollover, around +3.5 s and +6.8 s. The last two controls also captured the collector's final native stream event for that minute. All early REST observations claimed closed.

| Boundary UTC | First REST BTC | Second REST BTC | +3.5 s BTC | +6.8 s BTC | Stream final BTC |
|---|---:|---:|---:|---:|---:|
| 09:43 | 77.679 | 82.324 | 83.522 | 83.522 | Unmeasured |
| 09:44 | 63.048 | 62.554 | 62.554 | 63.097 | 63.097 |
| 09:45 | 50.829 | 50.829 | 55.028 | 63.045 | 63.045 |

At 09:45 the +3.5 s read reported a low and close of 46962.3 while the stream and +6.8 s response both reported 46960. The +3.5 s response took 264.58 ms in the collector, inconsistent with a simple local two-second cache hit. Upstream staleness duration is unknown. A larger fixed delay would still be a heuristic. The frontend's existing stream merge compares revisions for closed candles, so a later REST receipt timestamp can prevent a genuine final stream event from correcting such a value. Chart impact was not directly measured.

**Recommended pending decision** — separate reads at rollover, keep a disputed latest REST row provisional and require agreement with the final Binance native stream event whenever present. When no final event is available, require a subsequent row in the same native response before claiming the previous tail is closed, otherwise show partial coverage. Keep the existing authoritative closed stream row when REST disagrees. Verify both arrival orders, missed stream updates, retries and corrections. Do not lengthen the cache lifetime or rewrite OHLCV history. No finality changes are merged. Leave sharing disabled pending resolution.

Reproduce with `node --use-system-ca scripts/g08/native-rollover.mjs 1m` on approved private staging. The recorded 09:45 run exited 1 as expected on conflict. It reads four snapshots and one bounded final stream observation. Earlier observations used a temporary equivalent probe, with no stream at 09:43 and a separate stream read at 09:44.
