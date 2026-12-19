import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createHash } from 'node:crypto';
import { brotliCompressSync } from 'node:zlib';
import { createServer as createHttpServer, request as httpRequest } from 'node:http';
import net from 'node:net';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createStagingStaticServer, matchStagingRoute, stagingUpstreams } from './staging-static-server.mjs';
import stagingProxyRoutes from './staging-proxy-routes.json' with { type: 'json' };

const routes = [
  { path: '/market-data/v1/native-candles', upstream: 'current', pool: 'native', timeoutMs: 1000 },
  { path: '/market-data/v2/liquidation-map', upstream: 'wallHistory', pool: 'heatmap', timeoutMs: 1000 },
  { path: '/market-data/v1/stream', upstream: 'current', pool: 'none', timeoutMs: 1000, websocket: true },
  { path: '/market-data/v1/health', upstream: 'current', pool: 'current', timeoutMs: 1000 },
  { path: '/market-data/v2/history/aggregation/capabilities', upstream: 'candleAggregation', pool: 'current', timeoutMs: 1000 },
  { path: '/market-data/v2/history/aggregation', upstream: 'candleAggregation', pool: 'history', timeoutMs: 1000 },
  { path: '/market-data/v2/history/walls', upstream: 'wallHistory', pool: 'history', timeoutMs: 1000 },
  { path: '/market-data', upstream: 'history', pool: 'history', timeoutMs: 1000, websocket: true },
];

async function listening(server) {
  if (server.listening) return server.address();
  await once(server, 'listening'); return server.address();
}

async function close(server) {
  if (!server?.listening) return;
  server.close(); await once(server, 'close');
}

async function fixture(maxProxyBodyBytes,localAccountHandler,sharedDemand=false) {
  const root = mkdtempSync(join(tmpdir(), 'iqterminal-static-server-'));
  const dist = join(root, 'dist'); mkdirSync(join(dist, 'assets'), { recursive: true });
  writeFileSync(join(dist, 'index.html'), '<!doctype html><title>IQTerminal</title>');
  const asset = Buffer.from('export const release = true;');
  writeFileSync(join(dist, 'assets/app-AbCdEf0123.js'), asset);
  writeFileSync(join(dist, 'assets/app-AbCdEf0123.js.br'), brotliCompressSync(asset));
  const releaseFile = join(root, 'release.json'); writeFileSync(releaseFile, JSON.stringify({ releaseId: 'front-back',...(sharedDemand?{configuration:{sharedDemand}}:{}) }));

  const upgrades = [], upgradedSockets = [], origins = []; let liveRequests = 0;
  const live = createHttpServer((request, response) => {
    liveRequests++;
    origins.push(request.headers.origin);
    const url = new URL(request.url ?? '/', 'http://upstream');
    if (url.pathname === '/v1/native-candles') {
      response.writeHead(200, {'server-timing':'total;dur=1'});
      setTimeout(()=>response.end('{}'),60);
      return;
    }
    if (url.pathname === '/v1/health') {
      response.writeHead(429, { 'content-type': 'application/json', 'retry-after': '3', 'cache-control': 'no-store', 'server-timing': 'gateway;dur=4' });
      response.end(JSON.stringify({ retryable: true, path: url.pathname, query: url.search })); return;
    }
    response.writeHead(404); response.end('not found');
  });
  live.on('upgrade', (request, socket) => {
    origins.push(request.headers.origin);
    upgradedSockets.push(socket);
    const key = request.headers['sec-websocket-key'];
    const accept = createHash('sha1').update(`${key}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest('base64');
    upgrades.push(request.url);
    socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
  });
  const heatmapSockets=new Set();let heatmapActive=0,heatmapPeak=0;
  const pendingPages=[];
  const wall = createHttpServer((request, response) => {
    if(sharedDemand&&request.url.startsWith('/v2/history/aggregation?')){
      pendingPages.push({request,response});return;
    }
    const url = new URL(request.url ?? '/', 'http://upstream');
    if (url.pathname === '/v2/history/aggregation/capabilities' || url.pathname === '/v2/history/aggregation') {
      response.writeHead(200, { 'content-type': 'application/json' });
      response.end(JSON.stringify({ path: url.pathname, query: url.search })); return;
    }
    if(url.pathname==='/v2/liquidation-map/test'){heatmapSockets.add(request.socket.remotePort);heatmapPeak=Math.max(heatmapPeak,++heatmapActive);setTimeout(()=>{heatmapActive--;response.end('prepared');},20);return;}
    if (url.pathname === '/v2/history/walls') {
      response.writeHead(200, { 'content-type': 'application/octet-stream' });
      response.write('first'); setTimeout(() => response.end('second'), 20); return;
    }
    response.writeHead(404); response.end('not found');
  });
  live.listen(0, '127.0.0.1'); wall.listen(0, '127.0.0.1');
  const [liveAddress, wallAddress] = await Promise.all([listening(live), listening(wall)]);
  const server = createStagingStaticServer({ staticRoot: dist, releaseFile, routes,
    upstreams: { current: `http://127.0.0.1:${liveAddress.port}`, history: `http://127.0.0.1:${wallAddress.port}`,
      candleAggregation: `http://127.0.0.1:${wallAddress.port}`, wallHistory: `http://127.0.0.1:${wallAddress.port}`,
      liquidationStream: `http://127.0.0.1:${liveAddress.port}` }, port: 0, maxProxyBodyBytes,localAccountHandler });
  const address = await listening(server);
  return { pendingPages,heatmapSockets,get heatmapPeak(){return heatmapPeak;},root, dist, server, live, wall, upgrades, upgradedSockets, origins, get liveRequests() { return liveRequests; }, base: `http://127.0.0.1:${address.port}` };
}

test('static output serves SPA routes, immutable compressed assets, revalidation, and release metadata', async t => {
  const f = await fixture(); t.after(async () => { f.upgradedSockets.forEach(socket => socket.destroy()); await close(f.server); await close(f.live); await close(f.wall); rmSync(f.root, { recursive: true, force: true }); });
  const page = await fetch(`${f.base}/chart/BTCUSDT`);
  assert.equal(page.status, 200); assert.equal(await page.text(), '<!doctype html><title>IQTerminal</title>');
  assert.match(page.headers.get('cache-control'), /no-cache/);
  const pageHead = await fetch(`${f.base}/`, { method: 'HEAD' });
  assert.equal(pageHead.status, 200); assert.equal(pageHead.headers.get('content-length'), String(Buffer.byteLength('<!doctype html><title>IQTerminal</title>')));
  const asset = await fetch(`${f.base}/assets/app-AbCdEf0123.js`, { headers: { 'accept-encoding': 'br, gzip' } });
  assert.equal(asset.status, 200); assert.equal(asset.headers.get('content-encoding'), 'br');
  assert.match(asset.headers.get('cache-control'), /immutable/);
  assert.equal(await asset.text(), 'export const release = true;');
  const etag = page.headers.get('etag');
  const unchanged = await fetch(`${f.base}/`, { headers: { 'if-none-match': etag } });
  assert.equal(unchanged.status, 304);
  const release = await fetch(`${f.base}/__staging/release.json`);
  const metadata = await release.json();
  assert.equal(metadata.release.releaseId, 'front-back'); assert.equal(metadata.ok, true);
  assert.equal((await fetch(`${f.base}/assets/missing-12345678.js`)).status, 404);
});

test('same-origin API proxy rewrites only the prefix, preserves retry status, and streams wall history', async t => {
  const f = await fixture(); t.after(async () => { f.upgradedSockets.forEach(socket => socket.destroy()); await close(f.server); await close(f.live); await close(f.wall); rmSync(f.root, { recursive: true, force: true }); });
  const health = await fetch(`${f.base}/market-data/v1/health?scope=live`);
  assert.equal(health.status, 429); assert.equal(health.headers.get('retry-after'), '3');
  assert.match(health.headers.get('server-timing'), /gateway;dur=4/);
  assert.doesNotMatch(health.headers.get('server-timing'), /nativeQueue/);
  assert.match(health.headers.get('server-timing'), /upstream;dur=/);
  assert.deepEqual(await health.json(), { retryable: true, path: '/v1/health', query: '?scope=live' });
  const wall = await fetch(`${f.base}/market-data/v2/history/walls?from=1&to=2`);
  assert.equal(wall.status, 200); assert.equal(await wall.text(), 'firstsecond');
});

test('candle aggregation proxy preserves capability and result paths and query parameters', async t => {
  const f = await fixture(); t.after(async () => { f.upgradedSockets.forEach(socket => socket.destroy()); await close(f.server); await close(f.live); await close(f.wall); rmSync(f.root, { recursive: true, force: true }); });
  for (const [path, query] of [
    ['/market-data/v2/history/aggregation/capabilities', '?market=perpetual'],
    ['/market-data/v2/history/aggregation', '?market=perpetual&wireVersion=6'],
  ]) {
    const response = await fetch(`${f.base}${path}${query}`);
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { path: path.replace('/market-data', ''), query });
  }
});

test('proxy rejects request bodies above the configured request limit before forwarding', async t => {
  const f = await fixture(5); t.after(async () => { await close(f.server); await close(f.live); await close(f.wall); rmSync(f.root, { recursive: true, force: true }); });
  const response = await fetch(`${f.base}/market-data/v1/health`, { method: 'POST', body: '123456' });
  assert.equal(response.status, 413); assert.equal((await response.json()).retryable, undefined);
  assert.equal(f.liveRequests, 0);
});

test('WebSocket upgrade is proxied to its specific live route', async t => {
  const f = await fixture(); t.after(async () => { f.upgradedSockets.forEach(socket => socket.destroy()); await close(f.server); await close(f.live); await close(f.wall); rmSync(f.root, { recursive: true, force: true }); });
  const address = f.server.address();
  const socket = net.connect(address.port, '127.0.0.1');
  t.after(() => socket.destroy());
  await once(socket, 'connect');
  const response = new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error('WebSocket handshake timed out')), 2000);
    socket.once('data', data => { clearTimeout(timeout); resolve(data.toString()); });
  });
  socket.write(['GET /market-data/v1/stream?channel=book HTTP/1.1', `Host: 127.0.0.1:${address.port}`,
    'Connection: Upgrade', 'Upgrade: websocket', 'Sec-WebSocket-Version: 13', 'Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==', '', ''].join('\r\n'));
  const handshake = await response;
  assert.match(handshake, /^HTTP\/1\.1 101 Switching Protocols/);
  assert.ok(handshake.toLowerCase().includes('sec-websocket-accept: s3pplmbitxaq9kygzzhzrbk+xoo='));
  assert.deepEqual(f.upgrades, ['/v1/stream?channel=book']);
  socket.destroy();
  await Promise.race([once(socket, 'close'), new Promise(resolve => setTimeout(resolve, 1000))]);
});

test('private HTTPS origin is checked before REST and WebSocket loopback forwarding', async t => {
  const f = await fixture(); t.after(async () => { f.upgradedSockets.forEach(socket => socket.destroy()); await close(f.server); await close(f.live); await close(f.wall); rmSync(f.root, { recursive: true, force: true }); });
  const targetOrigin = `http://127.0.0.1:${f.live.address().port}`;
  const api = origin => new Promise((resolve, reject) => {
    const request = httpRequest(`${f.base}/market-data/v1/health`, { headers: { host: 'terminal.tail.test:8443', origin } }, response => { response.resume(); response.on('end', () => resolve(response.statusCode)); });
    request.on('error', reject); request.end();
  });
  assert.equal(await api('https://terminal.tail.test:8443'), 429);
  assert.equal(f.origins.at(-1), targetOrigin);
  const before = f.liveRequests;
  for (const origin of ['https://evil.example', 'null', 'https://terminal.tail.test:8444']) {
    assert.equal(await api(origin), 403);
  }
  assert.equal(f.liveRequests, before);
  const handshake = async origin => {
    const socket = net.connect(f.server.address().port, '127.0.0.1');
    t.after(() => socket.destroy()); await once(socket, 'connect');
    const reply = new Promise((resolve, reject) => { const timeout = setTimeout(() => reject(Error('handshake timeout')), 2000); socket.once('data', value => { clearTimeout(timeout); resolve(value.toString()); }); });
    socket.write(['GET /market-data/v1/stream HTTP/1.1', 'Host: terminal.tail.test:8443', `Origin: ${origin}`, 'Connection: Upgrade', 'Upgrade: websocket', 'Sec-WebSocket-Version: 13', 'Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==', '', ''].join('\r\n'));
    const value = await reply; socket.destroy(); return value;
  };
  assert.match(await handshake('https://evil.example'), /^HTTP\/1.1 403/);
  assert.equal(f.upgrades.length, 0);
  assert.match(await handshake('https://terminal.tail.test:8443'), /^HTTP\/1.1 101/);
  assert.equal(f.origins.at(-1), targetOrigin);
});

test('server and Pi route presets stay loopback-only and retain separate live/history targets', () => {
  const server = stagingUpstreams('server', {}), pi = stagingUpstreams('pi', {});
  assert.equal(new URL(server.current).port, '18911');
  assert.equal(new URL(server.publicMarkets).port, '18910');
  assert.equal(new URL(pi.publicMarkets).port, '18780');
  assert.equal(new URL(server.wallHistory).port, '18892');
  assert.equal(new URL(server.candleAggregation).port, '18780');
  assert.equal(new URL(pi.current).port, '18781');
  assert.equal(new URL(pi.history).port, '18780');
  assert.equal(new URL(pi.candleAggregation).port, '18780');
  assert.equal(new URL(stagingUpstreams('server', { IQ_CANDLE_AGGREGATION_PORT: '18782' }).candleAggregation).port, '18782');
  assert.equal(matchStagingRoute('/market-data/v1/stream', routes).upstream, 'current');
  assert.throws(() => stagingUpstreams('server', { IQ_UPSTREAM_CURRENT: 'http://example.com' }), /loopback/);
});

test('single and batched prepared footprints use the v3 checkpoint reader without moving current or legacy reads',()=>{
  for(const preset of ['server','pi']){
    const upstreams=stagingUpstreams(preset,{});
    assert.equal(new URL(upstreams.footprintHistory).port,'18780');
  }
  for(const suffix of ['footprints','footprints-batch']){
    const route=matchStagingRoute('/market-data/v2/history/'+suffix,stagingProxyRoutes);
    assert.equal(route.upstream,'footprintHistory');
    assert.equal(route.pool,'history');
  }
  assert.equal(matchStagingRoute('/market-data/v2/history/footprint-current',stagingProxyRoutes).upstream,'current');
  assert.equal(matchStagingRoute('/market-data/v1/footprints',stagingProxyRoutes).upstream,'history');
});

test('production manifest routes current, wall, history, liquidations, and watch requests to their intended lanes', () => {
  const route = path => matchStagingRoute(path, stagingProxyRoutes);
  assert.equal(route('/market-data/v2/liquidation-map/manifest').pool,'heatmap');
  assert.equal(route('/market-data/v1/stream').upstream, 'current');
  assert.equal(route('/market-data/v1/level-watches/stream').upstream, 'watch');
  assert.equal(route('/market-data/v1/liquidations/stream').upstream, 'liquidationStream');
  assert.equal(route('/market-data/v1/liquidations').upstream, 'liquidations');
  assert.equal(route('/market-data/v1/footprints').upstream, 'history');
  assert.equal(route('/market-data/v1/native-candles').upstream, 'nativeHistory');
  assert.equal(route('/market-data/v2/history/walls/reader').upstream, 'wallControl');
  assert.equal(route('/market-data/v2/history/walls/preparation').upstream, 'wallControl');
  assert.equal(route('/market-data/v2/history/walls/part').upstream, 'wallHistory');
  assert.equal(route('/market-data/v1/raw-open-interest').upstream, 'history');
  assert.equal(route('/market-data/v2/history/aggregation/capabilities').upstream, 'candleAggregation');
  assert.equal(route('/market-data/v2/history/aggregation/capabilities').pool, 'current');
  assert.equal(route('/market-data/v2/history/aggregation').upstream, 'candleAggregation');
  assert.equal(route('/market-data/v2/history/aggregation').pool, 'history');
});

test('hosted static server never exposes local credential routes or serves an SPA fallback for them',async t=>{
 const f=await fixture();t.after(async()=>{await close(f.server);await close(f.live);await close(f.wall);rmSync(f.root,{recursive:true,force:true});});
 const result=await fetch(`${f.base}/local-account/session`,{method:'POST'});assert.equal(result.status,404);assert.match(result.headers.get('content-type'),/application\/json/);assert.equal(f.liveRequests,0);
});
test('installed loopback application can attach a narrow handler independently of market-data routing',async t=>{
 let requests=0;const f=await fixture(undefined,async(request,response,url)=>{requests++;assert.equal(url.pathname,'/local-account/health');response.writeHead(200,{'content-type':'application/json','cache-control':'no-store'});response.end(JSON.stringify({local:true}));});t.after(async()=>{await close(f.server);await close(f.live);await close(f.wall);rmSync(f.root,{recursive:true,force:true});});
 assert.deepEqual(await(await fetch(`${f.base}/local-account/health`)).json(),{local:true});assert.equal(requests,1);assert.equal(f.liveRequests,0);
 assert.throws(()=>createStagingStaticServer({bindHost:'0.0.0.0',localAccountHandler:()=>{}}),/loopback-only/);
});
test('only installed local account mode adds a document CSP without enabling inline script or unsafe eval',async t=>{
 const local=await fixture(undefined,(_req,res)=>res.end()),hosted=await fixture();t.after(async()=>{for(const f of [local,hosted]){await close(f.server);await close(f.live);await close(f.wall);rmSync(f.root,{recursive:true,force:true});}});
 const localResponse=await fetch(local.base),policy=localResponse.headers.get('content-security-policy');await localResponse.arrayBuffer();assert.match(policy,/script-src 'self'/);assert.match(policy,/script-src-attr 'none'/);assert.match(policy,/frame-ancestors 'none'/);assert(!/script-src[^;]*'unsafe-inline'/.test(policy));assert(!policy.includes('unsafe-eval'));const hostedResponse=await fetch(hosted.base);assert.equal(hostedResponse.headers.get('content-security-policy'),null);await hostedResponse.arrayBuffer();
});

test('prepared heatmap proxy reuses sockets and caps independent upstream concurrency at three',async t=>{
 const f=await fixture();t.after(async()=>{await close(f.server);await close(f.live);await close(f.wall);rmSync(f.root,{recursive:true,force:true});});
 for(let i=0;i<3;i++)assert.equal(await(await fetch(f.base+'/market-data/v2/liquidation-map/test')).text(),'prepared');assert.equal(f.heatmapSockets.size,1);
 await Promise.all(Array.from({length:10},async()=>assert.equal(await(await fetch(f.base+'/market-data/v2/liquidation-map/test')).text(),'prepared')));assert.equal(f.heatmapPeak,3);assert.equal(f.heatmapSockets.size,3);
});

test('ten historical clients share before socket admission and only the last release cancels',async t=>{
  const f=await fixture(undefined,undefined,true);
  t.after(async()=>{f.server.closeAllConnections();f.wall.closeAllConnections();await close(f.server);await close(f.live);await close(f.wall);rmSync(f.root,{recursive:true,force:true});});
  const url=f.base+'/market-data/v2/history/aggregation?wireVersion=6&beforeFirstExecution=a&originId=one';
  const until=async predicate=>{
    for(let i=0;i<200&&!predicate();i++)await new Promise(r=>setTimeout(r,5));
    assert.ok(predicate());
  };
  let arrivals=0;f.server.on('request',()=>arrivals++);
  const a=new AbortController();
  const first=fetch(url,{signal:a.signal}).catch(e=>e.name);
  const clients=Array.from({length:9},()=>fetch(url));
  await until(()=>arrivals===10&&f.pendingPages.length===1);
  a.abort();assert.equal(await first,'AbortError');
  assert.equal(f.pendingPages[0].response.destroyed,false);
  f.pendingPages[0].response.end('history');
  const results=await Promise.all(clients);
  for(const response of results)assert.equal(await response.text(),'history');
  assert.equal(f.pendingPages.length,1);
  const b=new AbortController();
  const last=fetch(url,{signal:b.signal}).catch(e=>e.name);
  const separate=fetch(url+'&afterRevision=2');
  await until(()=>f.pendingPages.length===3);
  b.abort();assert.equal(await last,'AbortError');
  await until(()=>f.pendingPages.find(p=>p.request.url.endsWith('one')&&p!==f.pendingPages[0])?.response.destroyed);
  f.pendingPages.find(p=>p.request.url.endsWith('=2')).response.end('different');
  assert.equal(await (await separate).text(),'different');
});

test('derived upgrades use the aggregation gateway while raw streams keep their current route',()=>{
 const path='/market-data/v2/history/aggregation/stream';
 const route=matchStagingRoute(path,stagingProxyRoutes);
 assert.equal(route.path,path);
 assert.equal(route.upstream,'candleAggregation');
 assert.equal(route.websocket,true);
 assert.equal(route.pool,'none');
 assert.equal(matchStagingRoute('/market-data/v1/stream',stagingProxyRoutes).upstream,'current');
});

test('native timing separates socket assignment from upstream headers without dropping server metrics', async t => {
  const f = await fixture();
  t.after(async () => { await close(f.server); await close(f.live); await close(f.wall); rmSync(f.root, { recursive:true, force:true }); });
  const delays = await Promise.all(['1m','5m','1h'].map(async interval => {
    const response = await fetch(f.base + '/market-data/v1/native-candles?interval=' + interval);
    assert.equal(await response.text(), '{}');
    const timing = response.headers.get('server-timing');
    assert.match(timing, /total;dur=1/);
    const queue = Number(/nativeQueue;dur=([\d.]+)/.exec(timing)?.[1]);
    assert.ok(queue >= 0 && queue <= Number(/upstream;dur=([\d.]+)/.exec(timing)?.[1]));
    return queue;
  }));
  assert.ok(Math.max(...delays) >= 30);
});
