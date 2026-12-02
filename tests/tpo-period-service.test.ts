import { expect,test } from 'vitest';
import { TpoService } from '../src/feed/tpo-service';
import { DEFAULT_TPO_SETTINGS,DAY_MS,MINUTE_MS } from '../src/indicators/tpo-engine';
import { tpoWindows,type TpoPeriod } from '../src/indicators/tpo-periods';
import type { TpoEvent,Command } from '../src/feed/protocol';
class Cache {
 values=new Map<string,unknown>();
 async getMany(keys:string[]){return new Map(keys.filter(key=>this.values.has(key)).map(key=>[key,this.values.get(key)]));}
 async putMany(entries:{key:string;value:unknown}[]){for(const entry of entries)this.values.set(entry.key,entry.value);}
}
const now=Date.UTC(2026,6,7,15),candle=(time:number,high=101)=>({time,open:100,high,low:99,close:100,closed:true});
async function until(check:()=>boolean){for(let i=0;i<500&&!check();i++)await new Promise(resolve=>setTimeout(resolve,5));expect(check()).toBe(true);}
const snapshots=(events:TpoEvent[])=>events.filter((event):event is Extract<TpoEvent,{sessions:unknown}>=>event.type==='tpo-snapshot');

test('period selection reuses one source, clears inactive models, caches separate profiles and patches only the current period',async()=>{
 const events:TpoEvent[]=[],commands:Command[]=[],cache=new Cache();let pages=0;
 const service=new TpoService({cache,emit:event=>events.push(event),marketCommand:command=>commands.push(command),transport:{now:()=>now,page:async(_series,from,to)=>{pages++;const bars=[];for(let t=from;t<to;t+=MINUTE_MS)bars.push(candle(t));return bars;}}});
 try{
  service.subscribe('period',{venue:'binance',market:'spot',interval:'15m'},DEFAULT_TPO_SETTINGS);await until(()=>snapshots(events).length===1);const count=pages;
  for(const [index,period] of (['weekly','monthly','asian','london','ny'] as TpoPeriod[]).entries()){
   service.updateSettings('period',{...DEFAULT_TPO_SETTINGS,period});await until(()=>snapshots(events).length===index+2);
   const event=snapshots(events).at(-1)!;
   const windows=tpoWindows(period,event.status.coverageFrom,event.status.coverageTo).windows;
   for(const session of event.sessions)expect(windows.some(window=>window.start===session.day&&window.end===(session.end??session.day+DAY_MS))).toBe(true);
   expect(event.sessions.length).toBeGreaterThan(0);expect(pages).toBe(count);expect(service.diagnostics().groups).toHaveLength(1);
  }
  expect(commands.filter(command=>command.type==='subscribe')).toHaveLength(1);
  service.updateSettings('period',{...DEFAULT_TPO_SETTINGS,period:'monthly'});await until(()=>snapshots(events).length===7);
  const before=service.diagnostics().profileRecomputes;
  const feed=commands.find((command):command is Extract<Command,{type:'subscribe'}>=>command.type==='subscribe')!;
  service.marketEvent({type:'patch',ids:[feed.id],key:'current',candles:[{t:now,o:100,h:102,l:99,c:101,v:0,closed:false,revision:2}]});
  await until(()=>events.some(event=>event.type==='tpo-patch'&&event.status.state!=='loading'));
  const patch=events.filter(event=>event.type==='tpo-patch'&&event.status.state!=='loading').at(-1)!;
  if(patch.type!=='tpo-patch')throw Error('Missing live patch');expect(patch.sessions).toHaveLength(1);
  expect(patch.sessions[0]!.day).toBe(Date.UTC(2026,6,1));expect(service.diagnostics().profileRecomputes-before).toBe(1);expect(pages).toBe(count);
 }finally{service.dispose();}
},30000);

test('a delayed older period calculation cannot overwrite the latest selection',async()=>{
 const events:TpoEvent[]=[],cache=new Cache();let release!:()=>void,blocked=false;
 const native=cache.getMany.bind(cache);cache.getMany=async keys=>{if(blocked&&keys.some(key=>key.startsWith('profile:')&&key.includes('weekly'))){blocked=false;await new Promise<void>(resolve=>{release=resolve;});}return native(keys);};
 const service=new TpoService({cache,emit:event=>events.push(event),transport:{now:()=>now,page:async(_series,from)=>[candle(from)]}});
 try{
  service.subscribe('race',{venue:'binance',market:'spot',interval:'15m'},DEFAULT_TPO_SETTINGS);await until(()=>snapshots(events).length===1);
  blocked=true;service.updateSettings('race',{...DEFAULT_TPO_SETTINGS,period:'weekly'});await until(()=>!!release);
  service.updateSettings('race',{...DEFAULT_TPO_SETTINGS,period:'monthly'});await until(()=>snapshots(events).length===2);
  const calculations=service.diagnostics().profileRecomputes;
  release();await new Promise(resolve=>setTimeout(resolve,30));expect(snapshots(events)).toHaveLength(2);expect(service.diagnostics().profileRecomputes).toBe(calculations);
  expect(snapshots(events).at(-1)!.sessions.every(session=>new Date(session.day).getUTCDate()===1)).toBe(true);
 }finally{release?.();service.dispose();}
});

test('cash-session previews find the last open Tokyo session across the New Year closure',async()=>{
 const time=Date.UTC(2027,0,3,12),events:TpoEvent[]=[];let release!:()=>void;
 const gate=new Promise<void>(resolve=>{release=resolve;});
 const service=new TpoService({cache:new Cache(),emit:event=>events.push(event),transport:{now:()=>time,page:async(_series,from,to)=>{if(from<time-15*DAY_MS)await gate;const bars=[];for(let t=from;t<to;t+=MINUTE_MS)bars.push(candle(t));return bars;}}});
 try{
  service.subscribe('tokyo',{venue:'binance',market:'spot',interval:'15m'},{...DEFAULT_TPO_SETTINGS,period:'asian'});
  await until(()=>events.some(event=>event.type==='tpo-patch'&&event.status.state==='loading'));
  const preview=events.find(event=>event.type==='tpo-patch'&&event.status.state==='loading')!;
  if(preview.type!=='tpo-patch')throw Error('Missing preview');expect(preview.sessions.at(-1)!.day).toBe(Date.UTC(2026,11,30));
 }finally{release();service.dispose();}
});

test('changing period during backfill immediately replaces the provisional profile without another source request',async()=>{
 const events:TpoEvent[]=[],commands:Command[]=[];let release!:()=>void;
 const gate=new Promise<void>(resolve=>{release=resolve;});
 const service=new TpoService({cache:new Cache(),emit:event=>events.push(event),marketCommand:command=>commands.push(command),transport:{now:()=>now,page:async(_series,from,to)=>{if(from<now-3*DAY_MS)await gate;const bars=[];for(let time=from;time<to;time+=MINUTE_MS)bars.push(candle(time));return bars;}}});
 try{
  service.subscribe('loading-period',{venue:'binance',market:'spot',interval:'15m'},DEFAULT_TPO_SETTINGS);
  await until(()=>events.some(event=>event.type==='tpo-patch'&&event.status.state==='loading'));
  service.updateSettings('loading-period',{...DEFAULT_TPO_SETTINGS,period:'monthly'});
  const previews=()=>events.filter((event):event is Extract<TpoEvent,{sessions:unknown}>=>event.type==='tpo-patch'&&event.status.state==='loading');
  await until(()=>previews().length>=2);
  expect(previews().at(-1)!.sessions.every(session=>new Date(session.day).getUTCDate()===1)).toBe(true);
  expect(snapshots(events)).toHaveLength(0);expect(commands.filter(command=>command.type==='subscribe')).toHaveLength(1);
  release();await until(()=>snapshots(events).length===1);expect(snapshots(events)[0]!.sessions.every(session=>new Date(session.day).getUTCDate()===1)).toBe(true);
 }finally{release();service.dispose();}
});
