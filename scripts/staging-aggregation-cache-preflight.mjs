import { execFileSync } from 'node:child_process';

const PRESETS = Object.freeze({
  '21-14': { label: 'TR 21–14', spec: { version: 1, kind: 'trend-reversal', continuation: '21', reversal: '14', distanceUnit: 'ticks' } },
  '32-19': { label: 'TR 32–19', spec: { version: 1, kind: 'trend-reversal', continuation: '32', reversal: '19', distanceUnit: 'ticks' } },
  '250-150': { label: 'TR 250–150', spec: { version: 1, kind: 'trend-reversal', continuation: '250', reversal: '150', distanceUnit: 'ticks' } },
  '70-42': { label: 'TR 70–42', spec: { version: 1, kind: 'trend-reversal', continuation: '70', reversal: '42', distanceUnit: 'ticks' } },
  '150-90': { label: 'TR 150–90', spec: { version: 1, kind: 'trend-reversal', continuation: '150', reversal: '90', distanceUnit: 'ticks' } },
  '100-60': { label: 'TR 100–60', spec: { version: 1, kind: 'trend-reversal', continuation: '100', reversal: '60', distanceUnit: 'ticks' } },
  '400-250': { label: 'TR 400–250', spec: { version: 1, kind: 'trend-reversal', continuation: '400', reversal: '250', distanceUnit: 'ticks' } },
});

const presetKey = process.argv[2];
const preset = PRESETS[presetKey];
if (!preset) throw Error(`Choose a supported staging preset: ${Object.keys(PRESETS).join(', ')}`);
const market = process.argv[3] ?? 'perpetual';
if (!['spot', 'perpetual'].includes(market)) throw Error('Choose a supported staging market: spot or perpetual');
const rowPrice = process.argv[4] ?? (market === 'spot' ? '0.01' : '0.1');
if (!/^(?:0|[1-9]\d*)(?:\.\d+)?$/.test(rowPrice) || rowPrice.length > 64) throw Error('Invalid staging row price');
const workerContainer = market === 'spot' ? 'iqterminal-spot-footprint-materializer' : 'iqterminal-footprint-materializer';
const stateDirectory = `footprint-history-${market}`;
const image = execFileSync('ssh', ['staging', `docker inspect --format '{{.Config.Image}}' ${workerContainer}`], { encoding: 'utf8', timeout: 25_000 }).trim();
const capability = JSON.parse(execFileSync('ssh', ['staging', `curl --max-time 10 -fsS 'http://127.0.0.1:18780/v2/history/aggregation/capabilities?market=${market}'`], { encoding: 'utf8', timeout: 15_000 }));
if (!image || capability.version !== 1 || capability.enabled !== true || capability.source !== `binance:${market}:BTCUSDT` || !capability.kinds?.includes('trend-reversal')) throw Error(`Binance ${market} aggregation capability is not ready`);

const remoteCode = [
  '(async()=>{',
  `const fs=require("node:fs"),root=${JSON.stringify(`/state/${stateDirectory}/candle-aggregation-r1`)};`,
  `const targetSpec=${JSON.stringify(preset.spec)};`,
  `const targetRowPrice=${JSON.stringify(rowPrice)};`,
  'const files=fs.existsSync(root)?fs.readdirSync(root).filter(x=>x.startsWith("job-")&&x.endsWith(".json")).sort():[];',
  'if(files.length>64)throw Error("Aggregation descriptor capacity exceeded");',
  'const jobs=files.map(file=>{const path=root+"/"+file,stat=fs.lstatSync(path);if(!stat.isFile()||stat.isSymbolicLink())throw Error("Invalid aggregation descriptor file");const raw=JSON.parse(fs.readFileSync(path,"utf8")),d=raw.body?.descriptor,s=d?.options?.spec;if(!d||s?.kind!=="trend-reversal")return null;const c=raw.body?.canonical;return {spec:{continuation:String(s.continuation),reversal:String(s.reversal),distanceUnit:s.distanceUnit},rowPrice:String(d.options.rowPrice),usedAt:raw.usedAt,anchorFrom:d.anchorFrom,to:d.to,canonical:c?.status??null,records:c?.state?.records??null,complete:c?.state?.complete??null};}).filter(Boolean);',
  'const matches=jobs.filter(j=>j.spec.continuation===targetSpec.continuation&&j.spec.reversal===targetSpec.reversal&&j.spec.distanceUnit===targetSpec.distanceUnit);',
  'const identityMatches=matches.filter(j=>j.rowPrice===targetRowPrice);',
  `console.log(JSON.stringify({version:1,observedAt:new Date().toISOString(),target:{preset:${JSON.stringify(presetKey)},label:${JSON.stringify(preset.label)},market:${JSON.stringify(market)},spec:targetSpec,rowPrice:targetRowPrice},worker:${JSON.stringify({build:image,enabled:capability.enabled,wireVersions:capability.wireVersions,source:capability.source})},cache:{descriptorCount:files.length,trendReversalJobs:jobs,matchingSpecJobs:matches,matchingIdentityJobs:identityMatches}}));`,
  '})().catch(error=>{console.error(error);process.exit(1);});',
].join('');
const shellQuote = value => "'" + value.replaceAll("'", "'\\''") + "'";
const remoteCommand = `docker exec ${workerContainer} node -e ${shellQuote(remoteCode)}`;
const output = execFileSync('ssh', ['staging', remoteCommand], { encoding: 'utf8', timeout: 25_000 });
const snapshot = JSON.parse(output.trim());
if (snapshot.version !== 1 || snapshot.target.preset !== presetKey || snapshot.target.market !== market || snapshot.target.rowPrice !== rowPrice || snapshot.worker.enabled !== true) throw Error('Invalid staging cache preflight response');
process.stdout.write(JSON.stringify(snapshot));
