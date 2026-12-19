// Five read-only GETs against private staging, one fixed interval, no retries.
import assert from 'node:assert/strict';
import {setTimeout as wait} from 'node:timers/promises';
import {readTiming} from './read-timing.mjs';

const interval=process.argv[2];
assert.ok(interval==='1m'||interval==='5m','Specify 1m or 5m');
const step=interval==='1m'?60000:300000;
const boundary=Math.ceil((Date.now()+3200)/step)*step;
const url='https://sd-fn-01.tailc14e8b.ts.net:8443/market-data/v1/native-candles?interval='+interval;
const fields=['o','h','l','c','v','quoteVolume'];

async function read(offset){
  await wait(Math.max(0,boundary+offset-Date.now()));
  const sent=Date.now()-boundary;
  const response=await fetch(url,{signal:AbortSignal.timeout(8500),redirect:'error'});
  assert.equal(response.status,200);
  const data=await response.json();
  assert.equal(data.source,'binance-native-kline');
  assert.equal(data.market,'perpetual');
  assert.equal(data.instrument,'binance:perpetual:BTCUSDT');
  const bar=data.candles.find(x=>x.t===boundary-step);
  assert.ok(bar&&typeof bar.closed==='boolean'&&fields.every(k=>Number.isFinite(bar[k])));
  return {sent,received:Date.now()-boundary,bar,timing:readTiming(response.headers.get('server-timing')||'')};
}

async function confirm(){
  await wait(Math.max(0,boundary+8000-Date.now()));
  const stream=new WebSocket('wss://sd-fn-01.tailc14e8b.ts.net:8443/market-data/v1/stream');
  return new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>finish(),4000);
    function finish(bar){
      clearTimeout(timer);
      stream.close();
      resolve(bar??null);
    }
    stream.onopen=()=>stream.send(JSON.stringify({type:'subscribe',after:0,from:Date.now()-900000,interval}));
    stream.onmessage=({data})=>{
      try{
        const x=JSON.parse(data);
        if(x.type==='native-candle'&&x.interval===interval&&x.source==='binance-native-kline'&&
          x.candle?.closed===true&&x.candle.t===boundary-step)finish(x.candle);
      }catch(error){reject(error);finish();}
    };
    stream.onerror=()=>finish();
  });
}

const [observations,streamFinal]=await Promise.all([Promise.all([-175,35,3500,6800,10500].map(read)),confirm()]);
const final=observations.at(-1).bar;
const diff=observations.map(({bar})=>fields.filter(k=>bar[k]!==final[k]));
const late=observations.slice(-2);
const stable=late.every(x=>x.bar.closed)&&!diff.at(-2).length&&late[1].sent-late[0].received>2000;
const crossed=observations[0].sent<0&&observations[0].received>=0;
const streamDiff=streamFinal&&observations.map(({bar})=>fields.filter(k=>bar[k]!==streamFinal[k]));
const conflict=observations.some(({bar},i)=>bar.closed&&(diff[i].length||streamDiff?.[i].length));
console.log(JSON.stringify({boundary,interval,observations,diff,streamFinal,streamDiff,stable,crossed,conflict}));
if(!streamFinal||conflict||!stable||!crossed)process.exitCode=1;
