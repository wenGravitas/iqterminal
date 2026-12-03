# Genuine source-backed temporary qualification harness

Authorized diagnostic harness, not staging release. Root/finish requested chaining candidate guard through incumbent admission. Created 2026-12-03T15:45:05.335896676Z, finite1800s execution, no automatic restart. Owner live qualification worker.

Remote container `iqterminal-tsize-qualification`, ID b60b7328bb0783635c7e783f2bbfb45932c73e8b70fa9d2f49837f7a00b4f605, host PID1829981 at inspection, cached immutable runtime image sha256:326af2b760862d84f03e50f1a55a5829d64630307c499e5cf1a4f939c55ec6ec (Node22.22.0). Readonly filesystem, USER1000 image default,512MiB,1CPU,48PIDs,all capabilities dropped,no-new-privileges. No incumbent container replaced/restarted. Old global SQL18790 remains authoritative for ALL candidate queries.

Topology: candidateAPI remote127.0.0.1:18930 -> candidateGuard127.0.0.1:18931 -> incumbentSQL127.0.0.1:18790 -> ClickHouse18123. Guard translates /guarded-history to root POST, so old admission sees normal authenticated visible/background SQL; original2total/1noncurrent budget still contains candidate traffic. New guard drains candidate client disconnects while retaining old upstream connection.

Readonly mounted remote `/tmp/iq-tsize-qualification` contains proxy.mjs,server.mjs,config.json and private0600 runtime.env. Exact current bundles:
- proxy f6c6db6afd5a2d59da3dd25ca663ba4da7d07ec1da2eb07b90f09457d0ee1f0c
- server 1c5619d5cabdc69440290df6250e60e9c86cea2cd77ce75365053dc79d96943c

Built using backend node_modules/.bin/esbuild src/sql-proxy-main.ts and src/trade-size-server.ts --bundle --platform=node --format=esm --packages=external. Local build products /tmp/iq-tsize-qual-proxy.mjs,/tmp/iq-tsize-qual-server.mjs. `/tmp/iq-tsize-start-qual.py` privately derives CH_PASSWORD from incumbent collector container env (never prints secret), writes0600 env file and launches docker. Central config version1,enabledfalse,sqlAdmission draintrue timeout15000; flags IQ_SQL_DRAIN_ON_DISCONNECT=1,IQ_STORAGE_CONFIG=/qualification/config.json. Checkpoints existing /opt/iqterminal/state mounted /sources:ro. Collectors default18784/perp18785/spot unchanged. Remote command launches each node process with timeout -s TERM1800, then waits; --rm removes stopped container.

Local SSH tunnels this worker created:
- PID1735912 local127.0.0.1:18932 -> staging127.0.0.1:18930, used by finish Vite4202.
- PID1735590 local127.0.0.1:18933 -> same endpoint, diagnostic.
Verify command lines/PID identity before cleanup. Keep18932 until finish confirms browser qualification complete. Stop diagnostic container before final permanent deployment claims18930. Exact cleanup targets: docker stop -t20 iqterminal-tsize-qualification; terminate these exact two SSH PIDs after identity verification; remove only named remote /tmp/iq-tsize-qualification directory after container stopped (contains private derived env). No other tunnels/state/checkpoints are cleanup targets. Existing app runtime/tunnels remain.

Final release recipe differs: build immutable current proxy+TSize images/bundles; target only incumbent sql-admission service with validated drain flags/config (see sql-proxy-upgrade-review.md), then add permanent TSize service18930 with CH_URL18790 and matching /health; do not leave chain/temporary independent proxy running. Candidate Dockerfile.trade-size builds endpoint only, so proxy image/bundle must be explicitly supplied separately. Preserve original rollback image and overlays.

Evidence genuine-api-parity.json:12 source-cut exact cases (fixed/custom,Spot/USD-M,24h historical/recentclosed/developing),8 closed304s,4 advancing replacement patches. genuine-rollover-parity.json: two real minutes,8013events,exact patch/source parity. SQL earlier artifact includes retained Bybit source records but backend API currently explicitly rejects Bybit; UI uses session-only authority. Never present Bybit SQL checks as retained endpoint qualification.

Bounded diagnostics: candidate API health had failures1 during concurrent qualification/browser activity; container tail30 showed only startup. No reason-specific failure logs available, so cause remains unclassified. Successful scripted qualifier passed its bounded retry policy; artifact timings are successful remote HTTP requests, not Pi rendering performance. Incumbent postcheck core containers healthy and old18790 limit2/reserved1 unchanged.
