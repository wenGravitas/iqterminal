import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {ProductStreams} from '../src/feed/product-stream';
import {coversAdvance,pageManifest} from '../src/aggregation/stream-coverage';
import {rangeFixtureFrame} from './fixtures/execution-ranges';
import {EXECUTION_FIXTURE_NOW as now} from './fixtures/execution-aggregation';
import type {RangeAggregationResponse} from '../src/aggregation/range-wire';

beforeEach(()=>{vi.useFakeTimers();});
afterEach(()=>{vi.useRealTimers();});
const product='a'.repeat(64),incarnation='b'.repeat(36),grant=product+'.'+incarnation;
class Socket {
 readyState=1;
 sent:any[]=[];
 onclose=(_event:{code:number})=>{};
 onmessage=(_event:{data:string})=>{};
 send(text:string){this.sent.push(JSON.parse(text));}
 close(code=1000){this.readyState=3;this.onclose({code});}
 push(data:unknown){this.onmessage({data:JSON.stringify(data)});}
}
function fixture(){
 const sockets:Socket[]=[];
 const streams=new ProductStreams(()=>{const socket=new Socket();sockets.push(socket);return socket as unknown as WebSocket;});
 const accepted=vi.fn(),failed=vi.fn();
 const stop=streams.subscribe('perpetual',grant,accepted,failed);
 const snapshot={generation:1,product,incarnation,revision:1,sourceCut:'3',sourceCursor:'3',type:'snapshot',
  rows:[{id:'one'}],to:100,payload:{frame:{mode:'snapshot',progress:{cursor:3}}}};
 const socket=sockets[0]!;
 return {sockets,streams,accepted,failed,stop,snapshot,socket};
}
it('multiplexes generations and resumes the accepted pin after a socket close',async()=>{
 const {sockets,streams,accepted,failed,stop,snapshot,socket}=fixture();
 const other=streams.subscribe('perpetual',grant,accepted,failed);
 expect(sockets.length).toBe(1);other();socket.push({...snapshot,generation:2});expect(accepted).not.toHaveBeenCalled();
 socket.push(snapshot);socket.close();await vi.advanceTimersByTimeAsync(251);
 expect(sockets[1]!.sent[0].resume).toMatchObject({revision:1,sourceCursor:'3',incarnation});
 sockets[1]!.push({...snapshot,revision:2});
 expect(accepted).toHaveBeenCalledTimes(2);expect(failed).not.toHaveBeenCalled();
 stop();expect(sockets[1]!.readyState).toBe(3);
});
it.each([{revision:2},{product:'unknown'},{sourceCut:'5'},{rows:[{id:'one'},{id:'one'}]}])('rejects invalid snapshots without ACK %o',bad=>{
 const {accepted,failed,snapshot,socket}=fixture();
 socket.push({...snapshot,...bad});
 expect(accepted).not.toHaveBeenCalled();expect(failed).toHaveBeenCalledOnce();
 expect(socket.sent.map(m=>m.type)).toEqual(['subscribe','unsubscribe']);
});
it('refuses conflicting duplicate content and stalled subscriptions',async()=>{
 const {snapshot,socket,failed}=fixture();
 socket.push(snapshot);socket.push({...snapshot,rows:[{id:'changed'}]});
 expect(failed).toHaveBeenCalledOnce();
 const idle=fixture();await vi.advanceTimersByTimeAsync(15001);
 expect(idle.failed).toHaveBeenCalledOnce();
});
it('checks entire execution spans and excludes forming bars from historical pins',()=>{
 const frame=rangeFixtureFrame(new URL('http://local/?from='+(now-900000)+'&to='+(now+5000)),0,3);
 const data:RangeAggregationResponse={version:6,scope:null,catalogue:null,frame};
 expect(coversAdvance(data,0)).toBe(true);
 expect(()=>pageManifest(data,'boundary')).toThrow();
 frame.candles=frame.candles.slice(1);
 expect(coversAdvance(data,0)).toBe(false);
 expect(coversAdvance(data,4)).toBe(false);
});

it('resumes one abrupt loss promptly and backs off on repeated loss',async()=>{
 const {sockets,snapshot,socket,failed,stop}=fixture();
 socket.push(snapshot);socket.close(1006);
 await vi.advanceTimersByTimeAsync(19);expect(sockets).toHaveLength(1);
 await vi.advanceTimersByTimeAsync(1);expect(sockets[1]!.sent[0].resume).toMatchObject({revision:1,sourceCursor:'3'});
 sockets[1]!.push({...snapshot,revision:2});sockets[1]!.close(1006);
 await vi.advanceTimersByTimeAsync(249);expect(sockets).toHaveLength(2);
 await vi.advanceTimersByTimeAsync(1);expect(sockets[2]!.sent[0].resume.revision).toBe(2);
 sockets[2]!.push({...snapshot,revision:3});
 await vi.advanceTimersByTimeAsync(5000);
 sockets[2]!.close(1006);await vi.advanceTimersByTimeAsync(20);
 expect(sockets[3]!.sent[0].resume.revision).toBe(3);
 expect(failed).not.toHaveBeenCalled();stop();
});
it('does not accelerate overload or reconnect after cancellation',async()=>{
 const {sockets,snapshot,socket,stop}=fixture();
 socket.push(snapshot);socket.close(1013);
 await vi.advanceTimersByTimeAsync(249);expect(sockets).toHaveLength(1);
 stop();await vi.advanceTimersByTimeAsync(1000);expect(sockets).toHaveLength(1);
});
it('fails closed when the resume transport drops before validation',async()=>{
 const {sockets,snapshot,socket,failed}=fixture();
 socket.push(snapshot);socket.close(1006);await vi.advanceTimersByTimeAsync(20);
 sockets[1]!.close(1006);await vi.advanceTimersByTimeAsync(500);
 expect(sockets).toHaveLength(2);expect(failed).toHaveBeenCalledOnce();
});
