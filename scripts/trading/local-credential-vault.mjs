import {scrypt,randomBytes,createCipheriv,createDecipheriv} from 'node:crypto';
import {promisify} from 'node:util';
import {open,mkdir,lstat,rename,unlink,link} from 'node:fs/promises';
import {constants} from 'node:fs';
import {dirname,join} from 'node:path';
const derive=promisify(scrypt),MAX=256*1024;
const KDF={N:32768,r:8,p:3,maxmem:40*1024*1024};
const aad=Buffer.from('iqterminal:local-lighter-credentials:v1:scrypt-32768-8-3:aes-256-gcm');
function passphrase(value){if(typeof value!=='string'||value.length<12||Buffer.byteLength(value)>1024)throw Error('Use a vault passphrase of 12–1024 characters');return value;}
async function privateFile(path){const f=await open(path,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);try{const s=await f.stat();if(!s.isFile()||s.uid!==process.getuid()||(s.mode&0o077)||s.size>MAX)throw Error('Credential vault must be a private, bounded regular file owned by this user');const bytes=Buffer.alloc(MAX+1);let length=0;while(length<bytes.length){const {bytesRead}=await f.read(bytes,length,bytes.length-length,null);if(!bytesRead)break;length+=bytesRead;}if(length>MAX)throw Error('Credential vault exceeds its size bound');return bytes.subarray(0,length);}finally{await f.close();}}
function decode(raw){let e;try{e=JSON.parse(raw.toString('utf8'));}catch{throw Error('Invalid encrypted credential vault');}if(e.version!==1||e.kdf!=='scrypt-32768-8-3'||e.cipher!=='aes-256-gcm'||Object.keys(e).sort().join(',')!=='cipher,ciphertext,iv,kdf,salt,tag,version')throw Error('Unsupported encrypted credential vault');for(const [name,size]of [['salt',32],['iv',12],['tag',16]])if(typeof e[name]!=='string'||Buffer.from(e[name],'base64').length!==size||Buffer.from(e[name],'base64').toString('base64')!==e[name])throw Error('Invalid encrypted credential vault');if(typeof e.ciphertext!=='string'||!e.ciphertext.length||e.ciphertext.length>MAX||Buffer.from(e.ciphertext,'base64').toString('base64')!==e.ciphertext)throw Error('Invalid encrypted credential vault');return e;}
/** Local-service-only encrypted storage. No transport, execution or auto-unlock.
 * The application validates credential/account bindings and live venue proof
 * before use. A vault cannot defend against a compromised same-user process. */
export class LocalCredentialVault{
 #path;#lock;#key;#salt;#value;#lane=Promise.resolve();#closed=false;#closing=false;#closePromise;#pending=0;
 constructor(path,lock){this.#path=path;this.#lock=lock;}
 static async open(path){
  const dir=dirname(path);await mkdir(dir,{recursive:true,mode:0o700});const s=await lstat(dir);if(!s.isDirectory()||s.isSymbolicLink()||s.uid!==process.getuid()||(s.mode&0o077))throw Error('Credential directory must be private and owned by this user');
  const lock=await open(`${path}.lock`,constants.O_CREAT|constants.O_EXCL|constants.O_WRONLY|constants.O_NOFOLLOW,0o600);try{await lock.writeFile(String(process.pid));await lock.sync();return new LocalCredentialVault(path,lock);}catch(e){await lock.close();await unlink(`${path}.lock`);throw e;}
 }
 #enqueue(work){if(this.#closing)return Promise.reject(Error('Credential vault is closing'));if(this.#pending>=16)return Promise.reject(Error('Credential vault operation capacity reached'));this.#pending++;const next=this.#lane.then(()=>{if(this.#closed)throw Error('Credential vault is closed');return work();});this.#lane=next.then(()=>{this.#pending--;},()=>{this.#pending--;});return next;}
 get unlocked(){return !!this.#key;}
 status(){return this.#enqueue(async()=>{try{decode(await privateFile(this.#path));return{exists:true,unlocked:this.unlocked};}catch(error){if(error.code==='ENOENT')return{exists:false,unlocked:false};throw error;}});}
 async #persist(value,exclusive=false){
  const clear=Buffer.from(JSON.stringify(value));if(clear.length>MAX/2){clear.fill(0);throw Error('Credential vault capacity reached');}
  const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',this.#key,iv);cipher.setAAD(aad);let ciphertext;try{ciphertext=Buffer.concat([cipher.update(clear),cipher.final()]);}finally{clear.fill(0);}
  const bytes=JSON.stringify({version:1,kdf:'scrypt-32768-8-3',cipher:'aes-256-gcm',salt:this.#salt.toString('base64'),iv:iv.toString('base64'),tag:cipher.getAuthTag().toString('base64'),ciphertext:ciphertext.toString('base64')});
  const temp=join(dirname(this.#path),`.credential-vault-${randomBytes(16).toString('hex')}`);let f;
  try{f=await open(temp,'wx',0o600);await f.writeFile(bytes);await f.sync();await f.close();f=undefined;if(exclusive){await link(temp,this.#path);await unlink(temp);}else await rename(temp,this.#path);const dir=await open(dirname(this.#path),'r');try{await dir.sync();}finally{await dir.close();}}catch(error){await f?.close();await unlink(temp).catch(()=>{});throw error;}
 }
 create(password){return this.#enqueue(async()=>{if(this.#key)throw Error('Credential vault is already unlocked');try{await lstat(this.#path);throw Error('Credential vault already exists; unlock it instead');}catch(e){if(e.code!=='ENOENT')throw e;}passphrase(password);this.#salt=randomBytes(32);this.#key=await derive(password,this.#salt,32,KDF);try{await this.#persist({version:1,records:[]},true);this.#value={version:1,records:[]};}catch(e){this.#key.fill(0);this.#key=undefined;throw e;}});}
 unlock(password){return this.#enqueue(async()=>{if(this.#key)throw Error('Credential vault is already unlocked');passphrase(password);const envelope=decode(await privateFile(this.#path)),key=await derive(password,Buffer.from(envelope.salt,'base64'),32,KDF);let clear;try{const decipher=createDecipheriv('aes-256-gcm',key,Buffer.from(envelope.iv,'base64'));decipher.setAAD(aad);decipher.setAuthTag(Buffer.from(envelope.tag,'base64'));clear=Buffer.concat([decipher.update(Buffer.from(envelope.ciphertext,'base64')),decipher.final()]);const value=JSON.parse(clear.toString('utf8'));if(value.version!==1||!Array.isArray(value.records)||value.records.length>64||Object.keys(value).sort().join(',')!=='records,version')throw Error('Invalid vault contents');this.#key=key;this.#salt=Buffer.from(envelope.salt,'base64');this.#value=value;}catch{key.fill(0);throw Error('Unable to unlock credential vault; check the passphrase and vault integrity');}finally{clear?.fill(0);}});}
 // Service-internal callers only. Never return these records in an HTTP response.
 read(){return this.#enqueue(()=>{if(!this.#key)throw Error('Unlock the credential vault first');return structuredClone(this.#value.records);});}
 replace(records){return this.#enqueue(async()=>{if(!this.#key)throw Error('Unlock the credential vault first');if(!Array.isArray(records)||records.length>64)throw Error('Credential vault capacity reached');const next={version:1,records:structuredClone(records)};await this.#persist(next);this.#value=next;});}
 lock(){return this.#enqueue(()=>{this.#key?.fill(0);this.#key=undefined;this.#salt=undefined;this.#value=undefined;});}
 close(){if(!this.#closePromise){this.#closing=true;this.#closePromise=(async()=>{await this.#lane;this.#closed=true;this.#key?.fill(0);this.#key=undefined;this.#value=undefined;const owned=await this.#lock.stat(),current=await lstat(`${this.#path}.lock`).catch(()=>null);await this.#lock.close();if(!current||current.isSymbolicLink()||current.dev!==owned.dev||current.ino!==owned.ino)throw Error('Credential vault ownership changed; replacement lock retained');await unlink(`${this.#path}.lock`);})();}return this.#closePromise;}
}
