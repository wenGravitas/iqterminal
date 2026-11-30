const safe=value=>Number.isSafeInteger(value)&&value>=0;
export function nativePublicKey(value){if(typeof value!=='string'||!/^(?:0x)?[0-9a-f]{80}$/i.test(value))throw Error('Unverified native API public key');return '0x'+value.replace(/^0x/i,'').toLowerCase();}
/** Only the documented index-255 complete response can establish catalogue
 * absence. A failed, paginated or ambiguous response proves no unused slot. */
export function verifiedAllKeys(proof){
 if(!proof||proof.status!==200||proof.queriedIndex!==255||!safe(proof.accountIndex))throw Error('A complete native key catalogue is required');const p=proof.payload;
 if(!p||p.code!==200||!Array.isArray(p.api_keys)||p.api_keys.length>255||Object.keys(p).some(k=>!['code','api_keys','message'].includes(k)))throw Error('Native key catalogue completeness is unverified');
 const keys=new Map();for(const row of p.api_keys){if(!row||row.account_index!==proof.accountIndex||!Number.isInteger(row.api_key_index)||row.api_key_index<0||row.api_key_index>254||!safe(row.nonce)||!safe(row.transaction_time)||keys.has(row.api_key_index))throw Error('Native key catalogue identity is ambiguous');keys.set(row.api_key_index,{accountIndex:row.account_index,apiKeyIndex:row.api_key_index,publicKey:nativePublicKey(row.public_key),nonce:row.nonce});}return keys;
}
export function selectUnusedKeySlot(proof){const keys=verifiedAllKeys(proof);for(let slot=4;slot<=254;slot++)if(!keys.has(slot))return slot;throw Error('No unused dedicated API-key slot is available');}
export function confirmUnusedKeySlot(proof,slot,explicit){const keys=verifiedAllKeys(proof);if(!Number.isInteger(slot)||slot<4||slot>254||keys.has(slot))throw Error('The selected native key slot is already occupied or reserved');if(!explicit||explicit.accountIndex!==proof.accountIndex||explicit.queriedIndex!==slot||explicit.status!==400||explicit.payload?.code!==21109||Object.hasOwn(explicit.payload,'api_keys'))throw Error('The selected native key slot could not be independently verified unused');return slot;}
export function requestedPermissions(value,nowSeconds=Math.floor(Date.now()/1000)){
 if(!value||Object.keys(value).some(k=>!['marketIds','allowedIps','validUntil'].includes(k))||!Array.isArray(value.marketIds)||!value.marketIds.length||value.marketIds.length>32||value.marketIds.some(m=>!Number.isInteger(m)||m<0||m>=2048)||new Set(value.marketIds).size!==value.marketIds.length||!Array.isArray(value.allowedIps)||value.allowedIps.length||!safe(value.validUntil)||value.validUntil<=nowSeconds||value.validUntil>nowSeconds+180*86400)throw Error('Choose explicit perpetual markets and a finite expiration up to 180 days');return{marketIds:[...value.marketIds].sort((a,b)=>a-b),allowedIps:[],validUntil:value.validUntil};
}
export function verifiedAppliedRestrictions(row,scope,expected,nowSeconds=Math.floor(Date.now()/1000)){
 if(!row||row.account_index!==scope.accountIndex||row.api_key_index!==scope.apiKeyIndex||nativePublicKey(row.public_key)!==nativePublicKey(scope.publicKey))throw Error('Registered native key identity changed');
 const r=row.restrictions,p=requestedPermissions(expected,nowSeconds);if(!r||Object.keys(r).some(k=>!['market_ids','series','allowed_ips','valid_until'].includes(k))||!Array.isArray(r.market_ids)||!Array.isArray(r.series)||r.series.length||!Array.isArray(r.allowed_ips)||r.allowed_ips.length||r.valid_until!==p.validUntil||r.market_ids.length!==p.marketIds.length||r.market_ids.some(m=>!Number.isInteger(m))||JSON.stringify([...r.market_ids].sort((a,b)=>a-b))!==JSON.stringify(p.marketIds))throw Error('The requested venue restrictions are not authoritatively confirmed');
 return{...p,publicKey:nativePublicKey(row.public_key),accountIndex:scope.accountIndex,apiKeyIndex:scope.apiKeyIndex,marketRestricted:true};
}
