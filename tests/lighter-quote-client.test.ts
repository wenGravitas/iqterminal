import {afterEach,describe,expect,it,vi} from 'vitest';
import {FoundationAccountClient} from '../src/trading/foundation/client';
class WorkerStub {
 static instances:WorkerStub[]=[];onmessage:any;onerror:any;sent:any[]=[];terminated=false;
 constructor(){WorkerStub.instances.push(this);}postMessage(value:any){this.sent.push(value);}terminate(){this.terminated=true;}
 emit(value:any){this.onmessage({data:value});}
}
afterEach(()=>vi.unstubAllGlobals());
describe('quote client ownership',()=>{
 it('fences released subscriptions, identities and old workers while reporting terminal failure',()=>{
  WorkerStub.instances=[];vi.stubGlobal('Worker',WorkerStub);
  const client=new FoundationAccountClient(),a=vi.fn(),b=vi.fn();const release=client.watchLighterQuote('mainnet',1,a);
  const old=WorkerStub.instances[0],id=old.sent[0].id;
  const value={environment:'mainnet',marketId:1,quote:null,error:'reconnecting'};
  old.emit({type:'quote',id,value:{...value,marketId:0}});expect(a).not.toHaveBeenCalled();
  old.emit({type:'quote',id,value});expect(a).toHaveBeenCalledTimes(1);release();old.emit({type:'quote',id,value});expect(a).toHaveBeenCalledTimes(1);
  client.watchLighterQuote('mainnet',1,b);old.onerror();expect(b.mock.lastCall?.[0].terminal).toBe(true);expect(old.terminated).toBe(true);
  client.watchLighterQuote('testnet',0,b);const next=WorkerStub.instances[1];old.onerror();expect(next.terminated).toBe(false);
  client.dispose();expect(next.terminated).toBe(true);
 });
});
