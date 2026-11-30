import {LocalCredentialVault} from './local-credential-vault.mjs';
import {LighterOnboardingProvider} from './lighter-onboarding-provider.mjs';
import {ImportedLighterAccounts} from './imported-lighter-accounts.mjs';
import {ManagedLighterReads} from './managed-lighter-reads.mjs';
import {LocalAccountGateway} from './local-account-gateway.mjs';
import {join,isAbsolute} from 'node:path';
/** Trusted installed application owner. HTTP callers cannot select filesystem,
 * Python, service origin, key mutation operation or execution configuration. */
export async function createLocalAccountRuntime({directory,python,origin='http://127.0.0.1:4173',port=8790}){
 if(!isAbsolute(directory)||!isAbsolute(python))throw Error('Installed local accounts require absolute trusted application paths');
 const vault=await LocalCredentialVault.open(join(directory,'credentials.v1.enc'));
 let provider,accounts,reads,closing=false;let closePromise;
 const beforeLock=async()=>{await accounts?.close();await reads?.close();provider?.close();accounts=reads=provider=undefined;};
 const afterUnlock=async()=>{if(closing)throw Error('Local account runtime is closing');if(accounts||reads||provider)throw Error('An account owner already exists');provider=new LighterOnboardingProvider();reads=new ManagedLighterReads({vault,python,directory,origin,port});accounts=new ImportedLighterAccounts({vault,provider,verifyCredential:r=>reads.verify(r),connectAccount:r=>reads.connect(r),disconnectAccount:id=>reads.remove(id)});try{await accounts.list();}catch{await beforeLock();throw Error('Saved local accounts require reconciliation before connection');}try{await reads.restore();}catch{/* Keep the verified encrypted registry available for explicit review/reconnect. No successful connection is reported. */}};
 const gateway=new LocalAccountGateway({origin,vault,beforeLock,afterUnlock,accounts:()=>accounts,readEvents:(cursor,signal)=>{if(!reads)throw Error('Unlock local accounts first');return reads.accountEvents(cursor,signal);},readAccounts:()=>{if(!reads)throw Error('Unlock local accounts first');return reads.readAccounts();}});
 return{handle:gateway.handle,close:()=>{if(!closePromise){closing=true;closePromise=gateway.close();}return closePromise;}};
}
