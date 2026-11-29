/** Private child transport. Events cannot consume a serialized command response. */
export function routeSignerMessage(line,identity,onInvalidation,onResponse){
 if(typeof line!=='string'||line.length>2*1024*1024)throw Error('Signer message size exceeded');
 const value=JSON.parse(line);
 if(!value||typeof value!=='object'||Array.isArray(value))throw Error('Invalid signer envelope');
 if(Object.hasOwn(value,'event')){
  if(value.event!=='account-invalidation'||Object.keys(value).some(k=>!['event','accountIndex','apiKeyIndex','reason'].includes(k))||value.accountIndex!==identity.accountIndex||value.apiKeyIndex!==identity.apiKeyIndex||!['connected','changed','disconnected'].includes(value.reason))throw Error('Invalid signer event identity');
  onInvalidation({reason:value.reason});return;
 }
 onResponse(value);
}
