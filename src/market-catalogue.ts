import { validListing, type Listing } from './market-identity';
import { registerListings } from './feed/protocol';
import type { CatalogueUpdate } from './feed/catalogue';
const CACHE='iq.market-catalogue.v1', FAVOURITES='iq.market-favourites.v1';
const listeners=new Set<()=>void>();
const sources=new Map<string,CatalogueUpdate>();
function read(key:string):unknown {try{return JSON.parse(localStorage.getItem(key)??'null');}catch{return null;}}
const cached=read(CACHE);
if(Array.isArray(cached))for(const item of cached)if(item&&typeof item.source==='string'&&Array.isArray(item.rows))sources.set(item.source,{...item,rows:item.rows.filter(validListing),state:'stale'});
for(const value of sources.values())registerListings(value.rows);
export function catalogueRows(){return [...sources.values()].flatMap(s=>s.rows);}
export function listingAvailability(m:Listing){
  const source=m.venue==='lighter'?'lighter:all':`${m.venue}:${m.product}`;
  const state=sources.get(source),found=state?.rows.find(row=>row.id===m.id);
  return found?.status??(state?.state==='ready'?'unavailable':m.status);
}
export function catalogueStates(){return [...sources.values()];}
export function observeCatalogue(listener:()=>void){listeners.add(listener);return()=>listeners.delete(listener);}
export function updateCatalogue(update:CatalogueUpdate){
  const old=sources.get(update.source);
  const rows=update.state==='ready'?update.rows:[...new Map([...(old?.rows??[]),...update.rows].map(row=>[row.id,row])).values()];
  // Remember listings removed from a successful catalogue so saved identities stay meaningful.
  const incoming=new Set(rows.map(r=>r.id));
  const retained=update.state==='ready'?(old?.rows??[]).filter(r=>!incoming.has(r.id)).slice(0,1000).map(r=>({...r,status:'unavailable'})):[];
  sources.set(update.source,{...update,rows:[...rows,...retained]});registerListings(rows);
  if(update.state==='ready')try{localStorage.setItem(CACHE,JSON.stringify([...sources.values()]));}catch{/* private mode/quota: in-memory catalogue remains usable */}
  for(const listener of listeners)listener();
}
export function readFavourites():Listing[]{const value=read(FAVOURITES);return Array.isArray(value)?value.filter(validListing):[];}
export function toggleFavourite(m:Listing){const rows=readFavourites(),found=rows.findIndex(r=>r.id===m.id);if(found<0)rows.push(m);else rows.splice(found,1);try{localStorage.setItem(FAVOURITES,JSON.stringify(rows));}catch{/* storage unavailable */}for(const listener of listeners)listener();}
const normalizeSearch=(s:string)=>s.toLowerCase().replace(/[\s/\-_]/g,'');
const searchIndex=new WeakMap<Listing,{base:string;pair:string;native:string;name:string;details:string}>();
function indexed(m:Listing){let value=searchIndex.get(m);if(!value){value={base:normalizeSearch(m.base),pair:normalizeSearch(`${m.base}${m.quote}`),native:normalizeSearch(m.native),name:normalizeSearch(m.name),details:normalizeSearch(`${m.venue} ${m.namespace??''} ${m.deployer??''} ${m.settlement??''}`)};searchIndex.set(m,value);}return value;}
const compare=(a:string,b:string)=>a<b?-1:a>b?1:0;
export function searchMarkets(rows:readonly Listing[],query:string){
  const q=normalizeSearch(query),ranked:Array<{m:Listing;rank:number}>=[];
  for(const m of rows){const index=indexed(m);const rank=!q?5:index.native===q||index.pair===q?0:index.base===q?1:index.native.startsWith(q)||index.pair.startsWith(q)?2:index.name.includes(q)?3:index.details.includes(q)?4:99;if(rank<99)ranked.push({m,rank});}
  return ranked.sort((a,b)=>a.rank-b.rank||compare(a.m.base,b.m.base)||compare(a.m.id,b.m.id)).map(r=>r.m);
}
