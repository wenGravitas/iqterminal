import {randomBytes,timingSafeEqual} from 'node:crypto';
const token=()=>randomBytes(32).toString('base64url');
const equal=(a,b)=>typeof a==='string'&&/^[A-Za-z0-9_-]{43}$/.test(a)&&a.length===b.length&&timingSafeEqual(Buffer.from(a),Buffer.from(b));
const COOKIE='iq.local.session';
/** Pair only with the installed, exact loopback application origin. Browsers
 * control Origin/Fetch Metadata; unrelated sites cannot forge them or read the
 * HttpOnly cookie. Same-user malware / compromised app JS is outside this boundary.
 * This grants a local UI session, never permission to trade or authorize a key. */
export class LocalAccountSessions{
 #sessions=new Map();#timer;#dead=false;#lastNow;
 constructor(origin,{now=Date.now,onExpired=()=>{}}={}){
  const u=new URL(origin);if(u.protocol!=='http:'||u.hostname!=='127.0.0.1'||u.origin!==origin||!u.port)throw Error('Local account sessions require an exact IPv4 loopback application origin');
  this.origin=origin;this.host=u.host;this.now=now;this.onExpired=onExpired;
 }
 boundary(request,{mutation=false}={}){
  const h=request.headers;if(this.#dead||h.host!==this.host||h['sec-fetch-site']!=='same-origin'||h['sec-fetch-dest']!=='empty'||h['x-iq-local-app']!=='1')throw Error('Open the installed IQ application to connect accounts');
  if(mutation?h.origin!==this.origin:h.origin!==undefined&&h.origin!==this.origin)throw Error('Local account origin rejected');
  if(h['sec-fetch-mode']!=='cors'&&h['sec-fetch-mode']!=='same-origin')throw Error('Local account request mode rejected');
 }
 #purge(){const now=this.now(),backward=this.#lastNow!==undefined&&now<this.#lastNow;this.#lastNow=now;for(const [key,s]of this.#sessions)if(backward||now>=s.until||now>=s.absolute||now<s.created){this.#sessions.delete(key);try{this.onExpired(s.id);}catch{}}if(!this.#sessions.size){clearInterval(this.#timer);this.#timer=undefined;}}
 #cookie(s){const maxAge=Math.max(0,Math.floor((Math.min(s.until,s.absolute)-this.now())/1000));return `${COOKIE}=${s.id}; Path=/local-account; HttpOnly; SameSite=Strict; Max-Age=${maxAge}`;}
 pair(request){this.boundary(request,{mutation:true});this.#purge();const cookies=String(request.headers.cookie??'').split(';').map(v=>v.trim()).filter(v=>v.startsWith(`${COOKIE}=`));if(cookies.length>1)throw Error('Reconnect this IQ account session');const existing=cookies.length?this.#sessions.get(cookies[0].slice(COOKIE.length+1)):undefined;if(existing){existing.until=Math.min(this.now()+15*60000,existing.absolute);return{cookie:this.#cookie(existing),body:{paired:true,csrf:existing.csrf,expiresAt:existing.until,absoluteExpiresAt:existing.absolute}};}if(this.#sessions.size>=8)throw Error('Too many local account sessions; close or disconnect another IQ tab');const now=this.now(),s={id:token(),csrf:token(),created:now,until:now+15*60000,absolute:now+60*60000};this.#sessions.set(s.id,s);if(!this.#timer)this.#timer=setInterval(()=>this.#purge(),5000);return{cookie:this.#cookie(s),body:{paired:true,csrf:s.csrf,expiresAt:s.until,absoluteExpiresAt:s.absolute}};}
 authenticate(request,{mutation=false}={}){this.boundary(request,{mutation});this.#purge();const cookies=String(request.headers.cookie??'').split(';').map(v=>v.trim()).filter(v=>v.startsWith(`${COOKIE}=`));if(cookies.length!==1)throw Error('Reconnect this IQ account session');const s=this.#sessions.get(cookies[0].slice(COOKIE.length+1));if(!s||mutation&&!equal(request.headers['x-iq-csrf'],s.csrf))throw Error('Reconnect this IQ account session');s.until=Math.min(this.now()+15*60000,s.absolute);return{id:s.id,cookie:this.#cookie(s),expiresAt:s.until};}
 revoke(request){const session=this.authenticate(request,{mutation:true});this.#sessions.delete(session.id);this.#purge();return `${COOKIE}=; Path=/local-account; HttpOnly; SameSite=Strict; Max-Age=0`;}
 revokeAll(){this.#sessions.clear();clearInterval(this.#timer);this.#timer=undefined;}
 get hasSessions(){return this.#sessions.size>0;}
 diagnostics(){this.#purge();return{sessions:this.#sessions.size,timer:!!this.#timer};}
 close(){this.#dead=true;this.revokeAll();}
}
