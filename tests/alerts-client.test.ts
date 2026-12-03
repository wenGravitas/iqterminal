import { describe, expect, it, vi } from 'vitest';
import { AlertsClient } from '../src/alerts/client';
import { alertInstrumentKey, type AlertSourceCapability, type AlertRecord } from '../src/alerts/model';
const record = (cursor:number,target='100'):AlertRecord => ({cursor,definition:{version:1,id:'11111111-1111-4111-8111-111111111111',owner:'owner',revision:cursor+1,status:'active',createdAt:1,updatedAt:1,source:{kind:'price',field:'last',instrument:{venue:'binance',product:'spot',native:'BTCUSDT',base:'BTC',quote:'USDT',label:'BTCUSDT'}},condition:{kind:'price.threshold',operator:'crossing',target,tickSize:'1'},frequency:'once',cooldownMs:0,expiresAt:null,name:'',message:'',delivery:{inApp:true,desktop:false,sound:'silent'}},runtime:{version:1,occurrence:0,lastTriggeredAt:null,activationSequence:null,baselineValue:null,evaluator:{}}});
const json=(value:unknown,status=200)=>new Response(JSON.stringify(value),{status,headers:{'Content-Type':'application/json'}});
async function fixture(initialSources: AlertSourceCapability[] = []) {
 let wire!:ReadableStreamDefaultController<Uint8Array>,page!: (value:Response)=>void,streamClosed=false,nextPage: Promise<Response> | undefined;
 const pageResponse=new Promise<Response>(resolve=>page=resolve), encoder=new TextEncoder();
 const frame=(name:string,data:unknown)=>wire.enqueue(encoder.encode(`event: ${name}\ndata: ${JSON.stringify(data)}\n\n`));
 const request=vi.fn(async(input:RequestInfo|URL,init?:RequestInit)=>{const path=String(input);if(path.endsWith('/session'))return json({version:1,owner:'owner',token:'a'.repeat(64),head:0,serverAt:Date.now(),sources:initialSources});
  if(path.includes('/stream?')) {const body=new ReadableStream<Uint8Array>({start(controller){wire=controller;frame('health',{version:1,ok:true,serverAt:Date.now(),sources:initialSources});}});init?.signal?.addEventListener('abort',()=>{if(!streamClosed){streamClosed=true;wire.close();}},{once:true});return new Response(body);}
  if(path.includes('?limit=500')) { if(nextPage){const next=nextPage;nextPage=undefined;return next;} return pageResponse; }if(path.endsWith('/sources'))return json({sources:initialSources,serverAt:Date.now()});return json({error:'Response uncertain'},503);
 });
 const client=new AlertsClient(true,request as typeof fetch);client.start();await vi.waitFor(()=>expect(wire).toBeDefined());
 return {client,request,frame,nextPage:(value:Promise<Response>)=>nextPage=value,page:(records:AlertRecord[])=>page(json({version:1,records,next:null,serverAt:Date.now()}))};
}
describe('installation alert synchronization',()=>{
 it.each(['0.1', null])('applies source health immediately and refreshes availability when tick metadata changes from %s',async(initialTick)=>{
  const row=record(1,'100.1');row.definition.condition.tickSize='0.1';const id=alertInstrumentKey(row.definition.source.instrument),at=Date.now();
  const source:AlertSourceCapability={id,source:row.definition.source,authority:'server',supported:true,tickSize:initialTick,health:{id,state:'live',reason:'Live',serverAt:at,lastObservedAt:at,lastPrice:'99.1',tickSize:initialTick,cursor:'1'}};
  const f=await fixture([source]);try{f.page([row]);await vi.waitFor(()=>expect(f.client.connection).toBe('online'));let respond!:(value:Response)=>void;f.nextPage(new Promise(resolve=>respond=resolve));
   f.frame('alerts',{version:1,cursor:2,serverAt:Date.now(),events:[{kind:'source',cursor:2,at:Date.now(),gap:true,health:{...source.health,state:'gap',reason:'Market tick changed',tickSize:'1',serverAt:Date.now()+1}}]});
   await vi.waitFor(()=>expect(f.client.source(row)?.health.state).toBe('gap'));expect(f.client.metadataRefreshing(row)).toBe(true);
   respond(json({version:1,records:[{...row,availability:{state:'unavailable',reason:'Target must use the current tick'}}],next:null,serverAt:Date.now()}));
   await vi.waitFor(()=>expect(f.client.metadataRefreshing(row)).toBe(false));expect(f.client.records.get(row.definition.id)?.availability?.state).toBe('unavailable');
  }finally{f.client.dispose();}
 });

 it('delayed stream frames cannot shift the clock estimate and make stale notifications appear fresh',async()=>{const f=await fixture();try{f.page([]);await vi.waitFor(()=>expect(f.client.connection).toBe('online'));const offset=f.client.serverOffset;f.frame('health',{version:1,ok:true,sources:[],serverAt:Date.now()-10000});await new Promise(resolve=>setTimeout(resolve,10));expect(f.client.serverOffset).toBeLessThanOrEqual(offset);}finally{f.client.dispose();}});
 it('a newer stream revision wins over an older concurrent snapshot page',async()=>{const f=await fixture();try{f.frame('alerts',{version:1,events:[{kind:'alert',cursor:2,at:Date.now(),alertId:record(2).definition.id,record:record(2,'101')}],cursor:2,serverAt:Date.now()});f.page([record(1)]);await vi.waitFor(()=>expect(f.client.connection).toBe('online'));expect([...f.client.records.values()][0].definition.condition.target).toBe('101');}finally{f.client.dispose();}});
 it('a stream deletion cannot be resurrected by a stale page',async()=>{const f=await fixture();try{f.frame('alerts',{version:1,events:[{kind:'alert',cursor:2,at:Date.now(),alertId:record(1).definition.id,record:null}],cursor:2,serverAt:Date.now()});f.page([record(1)]);await vi.waitFor(()=>expect(f.client.connection).toBe('online'));expect(f.client.records.size).toBe(0);}finally{f.client.dispose();}});
 it('uncertain writes never retry automatically and preserve the supplied request key',async()=>{const f=await fixture();try{f.page([]);await vi.waitFor(()=>expect(f.client.connection).toBe('online'));const {version,id,owner,revision,status,createdAt,updatedAt,...input}=record(1).definition;await expect(f.client.create(input,'unchanged-request-key' as ReturnType<typeof crypto.randomUUID>)).rejects.toThrow('Response uncertain');const calls=f.request.mock.calls.filter(([,init])=>init?.method==='POST');expect(calls).toHaveLength(1);expect(new Headers(calls[0][1]?.headers).get('Idempotency-Key')).toBe('unchanged-request-key');}finally{f.client.dispose();}});
});
