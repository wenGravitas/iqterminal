# Alerts R1 isolated staging deployment

Verified private candidate: https://sd-fn-01.tailc14e8b.ts.net:8446/

Deployed implementation revisions are frontend `b691866825df19b0968f27befffffa6bfa392bd6` (dev) and companion `e1e8ab46fb877075f8a8ff30abcea2b04dd6f114` (feature/alerts-r1). Later documentation commits do not change the immutable deployed code. Main was not merged.

The isolated evaluator listens on loopback 18920, with its own SQLite state at `/home/daz/iqterminal-alerts-r1/state` (0700). The read-only frontend release listens on 4190, exposed by tailnet-only Tailscale Serve 8446. Existing 8443 and 8444 mappings remain unchanged. Containers `iqterminal-alerts-r1` and `iqterminal-alerts-r1-web` are healthy; incumbent collectors and clients remain running.

Backend image: `sha256:573aa00276c2c7eb682bf74ff0393be799790961fe8bbdd429d019acfeb15a3d`. Frontend image: `sha256:74370c5585ffff586d41933e0bd69a90ec1ca66ddd7953455fe6fb7ecb406e74`.

With no frontend connected, genuine Binance Spot and Perpetual probes each produced one durable event. After restarting only the candidate authority, both retained the same single occurrence while source cursors advanced. Probe definitions were deleted. See [restart receipt](../../artifacts/alerts-r1/staging-live.json).

The production browser then created a genuine alert through the native chart context menu, observed its toast in 2,582 ms, verified persistence after reload, deleted the definition through the widget and verified retained history. Dark/light screenshots and [UI receipt](../../artifacts/alerts-r1-staging-ui.json) are in the frontend repository. No diagnostics or fixture runtime was present. Final authority health reports zero definitions, zero active sources and no evaluation failure.

Rollback removes only this candidate exposure and stops its containers, preserving state and images:

```sh
ssh staging 'sudo tailscale serve --https=8446 off'
ssh staging 'docker stop iqterminal-alerts-r1-web iqterminal-alerts-r1'
```

Do not alter incumbent Serve mappings, collectors or production services. Start the two candidate containers and restore the 8446 mapping to 127.0.0.1:4190 to resume this candidate.
