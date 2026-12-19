# G08v decision request — native Binance REST candle finality

Initial status is pending approval. This is separate from permission to restart the private collector.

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
