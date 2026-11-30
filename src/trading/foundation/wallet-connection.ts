/** EIP-6963 discovery and EIP-1193 connection only. No signing or private keys.
 * Provider requests cannot be cancelled: a timed-out approval keeps its single
 * request slot until the wallet settles it; late results never restore identity. */
export interface WalletProvider {
 request(args:{method:string;params?:unknown[]}):Promise<unknown>;
 on(event:string,listener:(value:unknown)=>void):void;
 removeListener(event:string,listener:(value:unknown)=>void):void;
}
export interface WalletChoice{id:string;name:string;rdns:string}
export interface WalletConnectionState{wallets:WalletChoice[];selected:string|null;owner:string|null;state:'idle'|'connecting'|'connected'|'disconnected'|'failed';message:string}
interface Entry{choice:WalletChoice;provider:WalletProvider}
const providerRequests=new WeakSet<WalletProvider>();
const address=/^0x[0-9a-f]{40}$/i;
const validProvider=(p:any):p is WalletProvider=>p&&typeof p.request==='function'&&typeof p.on==='function'&&typeof p.removeListener==='function';
export class WalletConnection {
 private entries=new Map<string,Entry>();private listeners=new Set<(state:WalletConnectionState)=>void>();private releaseProvider?:()=>void;private cancelAttempt?:()=>void;
 private selected:string|null=null;private owner:string|null=null;private state:WalletConnectionState['state']='idle';private message='Choose your wallet.';private generation=0;private pending=false;private dead=false;
 constructor(private surface:Pick<Window,'addEventListener'|'removeEventListener'|'dispatchEvent'>&{ethereum?:unknown}=window,private timeoutMs=60000){
  if(!Number.isInteger(timeoutMs)||timeoutMs<1||timeoutMs>120000)throw Error('Wallet approval deadline must be bounded');
  this.surface.addEventListener('eip6963:announceProvider',this.announce as EventListener);
  this.surface.dispatchEvent(new Event('eip6963:requestProvider'));
 }
 private announce=(event:Event)=>{if(this.dead)return;try{
  const {info,provider}=(event as CustomEvent).detail??{};
  if(!info||typeof info.uuid!=='string'||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(info.uuid)||typeof info.name!=='string'||!info.name.trim()||info.name.length>64||typeof info.rdns!=='string'||info.rdns.length>255||!/^[a-z0-9.-]+$/i.test(info.rdns)||!validProvider(provider)||this.entries.has(info.uuid))return;
  const previous=[...this.entries.values()].find(e=>e.provider===provider);if(previous){if(previous.choice.id!=='injected')return;this.entries.delete('injected');if(this.selected==='injected')this.selected=info.uuid;}if(this.entries.size>=16)return;
  this.entries.set(info.uuid,{choice:{id:info.uuid,name:info.name.trim(),rdns:info.rdns},provider});this.notify();
 }catch{/* An untrusted extension announcement cannot break account setup. */}};
 discover(){if(this.dead)return;this.surface.dispatchEvent(new Event('eip6963:requestProvider'));}
 snapshot():WalletConnectionState{
  // Legacy injection is a fallback, never a silent choice between announcements.
  if(!this.entries.size&&!this.dead){try{const p=this.surface.ethereum;if(validProvider(p))this.entries.set('injected',{choice:{id:'injected',name:'Browser wallet',rdns:''},provider:p});}catch{}}
  return {wallets:[...this.entries.values()].map(e=>({...e.choice})),selected:this.selected,owner:this.owner,state:this.state,message:this.message};
 }
 subscribe(listener:(state:WalletConnectionState)=>void){if(this.dead)throw Error('Wallet connection is closed');this.listeners.add(listener);listener(this.snapshot());return()=>this.listeners.delete(listener);}
 private notify(){const state=this.snapshot();for(const listener of [...this.listeners])try{listener(state);}catch{/* UI observers do not own the wallet request. */}}
 private invalidate(message:string){this.generation++;this.cancelAttempt?.();this.owner=null;this.state='disconnected';this.message=message;this.notify();}
 async connect(id:string){
  if(this.dead)throw Error('Wallet connection is closed');if(this.pending)throw Error('A wallet approval is still open. Complete or reject it in your wallet.');
  const entry=this.entries.get(id);if(!entry)throw Error('Choose an available wallet');if(providerRequests.has(entry.provider))throw Error('A wallet approval is still open. Complete or reject it in your wallet.');
  this.releaseProvider?.();this.releaseProvider=undefined;this.owner=null;this.selected=id;this.state='connecting';this.message='Approve the connection in your wallet.';const generation=++this.generation;
  let announcedOwner:string|undefined;
  const accountChanged=(value:unknown)=>{if(this.state==='connecting'&&generation===this.generation){announcedOwner=Array.isArray(value)&&typeof value[0]==='string'&&address.test(value[0])?value[0].toLowerCase():'';return;}this.invalidate('Wallet account changed. Connect again to review this account.');};
  const chainChanged=()=>this.invalidate('Wallet network changed. Connect again before authorizing IQ.');
  const disconnected=()=>this.invalidate('Wallet disconnected. Reconnect to continue.');
  const handlers=[['accountsChanged',accountChanged],['chainChanged',chainChanged],['disconnect',disconnected]] as const;
  try{for(const [event,handler]of handlers)entry.provider.on(event,handler);}catch{for(const [event,handler]of handlers)try{entry.provider.removeListener(event,handler);}catch{}throw Error('This wallet does not support account-change notifications');}
  this.releaseProvider=()=>{for(const [event,handler]of handlers)try{entry.provider.removeListener(event,handler);}catch{}};this.pending=true;providerRequests.add(entry.provider);this.notify();
  let timer:ReturnType<typeof setTimeout>|undefined;
  try{
   const result=await new Promise<unknown>((resolve,reject)=>{
    this.cancelAttempt=()=>reject(Error('Wallet selection changed; connect again.'));
    timer=setTimeout(()=>reject(Error('Wallet approval timed out. Complete or reject the open request in your wallet.')),this.timeoutMs);
    Promise.resolve().then(()=>{if(this.dead||generation!==this.generation)throw Error('Wallet connection changed');return entry.provider.request({method:'eth_requestAccounts'});}).then(resolve,reject).finally(()=>{this.pending=false;providerRequests.delete(entry.provider);});
   });
   if(this.dead||generation!==this.generation)throw Error('Wallet selection changed; connect again.');
   if(!Array.isArray(result)||!result.length||result.length>100||result.some(a=>typeof a!=='string'||!address.test(a)))throw Error('The wallet returned an invalid public account');
   if(announcedOwner!==undefined&&announcedOwner!==result[0].toLowerCase())throw Error('Wallet account changed during connection. Connect again.');
   this.owner=result[0].toLowerCase();this.state='connected';this.message='Wallet connected. Select your Lighter account.';this.notify();if(!this.owner||generation!==this.generation)throw Error('Wallet changed during connection. Connect again.');return this.owner;
  }catch(error){if(!this.dead&&generation===this.generation){this.owner=null;this.state='failed';this.message=(error as {code?:number})?.code===4001?'Wallet connection declined. You can try again.':error instanceof Error?error.message:'Wallet connection failed.';this.notify();}throw Error(this.message);}
  finally{clearTimeout(timer);if(generation===this.generation)this.cancelAttempt=undefined;}
 }
 disconnect(){if(this.dead)return;this.invalidate('Wallet disconnected from IQ. Venue accounts and orders are unchanged.');this.releaseProvider?.();this.releaseProvider=undefined;this.selected=null;this.notify();}
 dispose(){if(this.dead)return;this.dead=true;this.generation++;this.cancelAttempt?.();this.cancelAttempt=undefined;this.releaseProvider?.();this.releaseProvider=undefined;this.surface.removeEventListener('eip6963:announceProvider',this.announce as EventListener);this.listeners.clear();this.entries.clear();this.owner=null;}
}
