import { validListing, listingId, type Listing, type MarketVenue, type Product, type Sector } from '../market-identity';
import { publicJSON, PublicDataError } from './public-request';
export const catalogueSources = ['binance:spot','binance:perpetual','bybit:spot','bybit:perpetual','hyperliquid:spot','hyperliquid:perpetual','lighter:all','coinbase:spot'] as const;
export type CatalogueSource = typeof catalogueSources[number];
export interface CatalogueUpdate { source:CatalogueSource; rows:Listing[]; state:'loading'|'ready'|'stale'|'failed'; at:number; error?:string }
const precision = (step:unknown) => {const n=Number(step);return n>0?Math.max(0,Math.ceil(-Math.log10(n))):undefined;};
/** Exact identities only. Deployer membership is deliberately not a sector. See docs/MARKET-SELECTOR.md. */
const sectors:Record<string,{sector:Sector;name?:string}> = {
  'xyz:GOLD':{sector:'Commodities',name:'Gold'},'xyz:SILVER':{sector:'Commodities',name:'Silver'},
  'xyz:TSLA':{sector:'Equities',name:'Tesla'},'xyz:NVDA':{sector:'Equities',name:'NVIDIA'},
  'xyz:SP500':{sector:'Indices',name:'S&P 500'},'xyz:EUR':{sector:'FX',name:'Euro'},
  'xyz:XYZ100':{sector:'Indices',name:'XYZ 100'},'xyz:EURUSD':{sector:'FX',name:'Euro / US Dollar'},'xyz:USDJPY':{sector:'FX',name:'US Dollar / Japanese Yen'},
};
function row(venue:MarketVenue,product:Product,fields:Omit<Listing,'id'|'venue'|'product'|'sector'> & {sector?:Sector}):Listing {
  const m={venue,product,sector:'Other' as Sector,...fields};return {...m,id:listingId(m)};
}
class PartialCatalogueError extends Error {}
export async function discover(source:CatalogueSource,signal:AbortSignal,publish:(rows:Listing[])=>void=()=>{}):Promise<Listing[]> {
  const [venue,rawProduct]=source.split(':') as [MarketVenue,Product|'all'],product=rawProduct==='all'?'perpetual':rawProduct;
  const read=(path:string,body?:unknown)=>publicJSON(venue,product,path,signal,body);
  if(venue==='binance'){
    const data=await read(product==='spot'?'/api/v3/exchangeInfo?showPermissionSets=false':'/fapi/v1/exchangeInfo');
    return data.symbols.filter((m:any)=>product==='spot'||m.contractType==='PERPETUAL').map((m:any)=>row(venue,product,{native:m.symbol,base:m.baseAsset,quote:m.quoteAsset,settlement:product==='perpetual'?m.marginAsset:undefined,name:`${m.baseAsset}/${m.quoteAsset}`,status:m.status==='TRADING'?'active':m.status,tickSize:Number(m.filters.find((f:any)=>f.filterType==='PRICE_FILTER')?.tickSize)||undefined,quantityDecimals:precision(m.filters.find((f:any)=>f.filterType==='LOT_SIZE')?.stepSize),sector:'Crypto',sectorSource:'venue crypto pair metadata'}));
  }
  if(venue==='bybit'){
    const rows:Listing[]=[];
    for(const category of product==='spot'?['spot']:['linear','inverse']){
      const seen=new Set<string>();let cursor='';
      do{
        const data=await read(`/v5/market/instruments-info?category=${category}&limit=1000${cursor?`&cursor=${encodeURIComponent(cursor)}`:''}`);
        for(const m of data.result.list)if(product==='spot'||m.contractType===(category==='inverse'?'InversePerpetual':'LinearPerpetual'))rows.push(row(venue,product,{native:m.symbol,base:m.baseCoin,quote:m.quoteCoin,settlement:m.settleCoin||undefined,...(category==='inverse'?{namespace:'inverse' as const,quantityUnit:'contracts' as const}:{}),name:`${m.baseCoin}/${m.quoteCoin}${m.fullName?` · ${m.fullName}`:''}`,status:m.status==='Trading'?'active':m.status,tickSize:Number(m.priceFilter?.tickSize)||undefined,quantityDecimals:precision(m.lotSizeFilter?.qtyStep??m.lotSizeFilter?.basePrecision),sector:'Other'}));
        cursor=data.result.nextPageCursor??'';if(cursor&&seen.has(cursor))throw Error('Bybit repeated discovery cursor');seen.add(cursor);
      }while(cursor&&!signal.aborted&&seen.size<30);
      if(cursor)throw Error('Bybit discovery exceeded pagination budget');
      publish([...rows]);
    }
    return rows;
  }

  if(venue==='hyperliquid'){
    if(product==='spot'){
      const meta=await read('/info',{type:'spotMeta'}),tokens=new Map<number,any>(meta.tokens.map((t:any)=>[t.index,t]));
      return meta.universe.map((m:any)=>{const base=tokens.get(m.tokens[0]),quote=tokens.get(m.tokens[1]);return row(venue,product,{native:m.index===0?'PURR/USDC':`@${m.index}`,base:base.name,quote:quote.name,name:`${base.name}/${quote.name}${base.fullName?` · ${base.fullName}`:''}`,quantityDecimals:base.szDecimals,status:'active',sector:'Crypto',sectorSource:'HyperCore spot token metadata'});});
    }
    const rows:Listing[]=[],spot=await read('/info',{type:'spotMeta'}),tokens=new Map<number,any>(spot.tokens.map((t:any)=>[t.index,t]));
    const append=async(dex:string)=>{const meta=await read('/info',{type:'meta',...(dex?{dex}:{})});
      const collateral=tokens.get(meta.collateralToken??0)?.name??(meta.collateralToken===undefined?'USDC':`token:${meta.collateralToken}`);
      for(const m of meta.universe){const tag=sectors[m.name];rows.push(row(venue,product,{native:m.name,base:m.name.split(':').at(-1),quote:'USD',settlement:collateral,name:tag?.name?`${m.name} · ${tag.name}`:m.name,deployer:dex||undefined,quantityDecimals:m.szDecimals,status:m.isDelisted?'delisted':'active',sector:tag?.sector??(dex?'Other':'Crypto'),sectorSource:tag?'trade.xyz Specification Index; exact identity mapping':dex?undefined:'Hyperliquid native crypto metadata'}));}
      publish([...rows]);};
    await append('');const dexes=await read('/info',{type:'perpDexs'});
    // Serial HIP-3 calls bound weighted /info traffic. Publish each deployer immediately.
    const failed:string[]=[];
    for(const dex of dexes)if(dex?.name){try{await append(dex.name);}catch{failed.push(dex.name);}}
    if(failed.length)throw new PartialCatalogueError(`Hyperliquid deployer discovery incomplete: ${failed.join(', ')}; retained listings remain available`);
    return rows;
  }
  if(venue==='lighter'){
    const data=await read('/api/v1/orderBooks');
    return data.order_books.filter((m:any)=>m.status==='active'&&(m.market_type==='perp'||m.market_type==='spot')).map((m:any)=>row(venue,m.market_type==='spot'?'spot':'perpetual',{native:String(m.market_id),base:m.symbol.split('/')[0],quote:m.market_type==='spot'?(m.symbol.split('/')[1]??'USDC'):'USD',settlement:m.market_type==='perp'?'USDC':undefined,name:m.symbol,status:m.status,quantityDecimals:m.supported_size_decimals,tickSize:10**-m.supported_price_decimals,sector:'Other',deployer:m.market_deployer}));
  }
  const data=await read('/products');return data.map((m:any)=>row(venue,'spot',{native:m.id,base:m.base_currency,quote:m.quote_currency,name:m.display_name??m.id,status:m.status==='online'&&!m.trading_disabled?'active':m.status==='online'?'disabled':m.status,tickSize:Number(m.quote_increment),quantityDecimals:precision(m.base_increment),sector:'Crypto',sectorSource:'Coinbase Exchange spot product metadata'}));
}
/** Independent source jobs never block one another. Failed refreshes retain their last success. */
export class CatalogueService {
  private values=new Map<CatalogueSource,CatalogueUpdate>();private successful=new Map<CatalogueSource,CatalogueUpdate>();private pending=new Set<CatalogueSource>();private retryAt=new Map<CatalogueSource,number>();
  constructor(private emit:(update:CatalogueUpdate)=>void){}
  /** Only a completed, fresh discovery can authorize a saved native identity. */
  resolve(saved:Listing):Listing|null{
    if(!validListing(saved))return null;
    const source:CatalogueSource=saved.venue==='lighter'?'lighter:all':`${saved.venue}:${saved.product}` as CatalogueSource;
    const proof=this.successful.get(source);
    if(!proof||Date.now()<proof.at||Date.now()-proof.at>15*60_000)return null;
    const current=proof.rows.find(row=>row.id===saved.id);
    if(!current||!validListing(current)||current.status!=='active')return null;
    for(const field of ['venue','product','native','base','quote','settlement','namespace','deployer'] as const)if(current[field]!==saved[field])return null;
    if((current.quantityUnit??'base')!==(saved.quantityUnit??'base'))return null;
    return {...current};
  }
  load(only?:CatalogueSource,active=false){for(const source of only?[only]:catalogueSources){const old=this.values.get(source);if(old)this.emit(old);if(!this.pending.has(source)&&(!old||Date.now()-old.at>=(active?10:15)*60_000)&&Date.now()>=(this.retryAt.get(source)??0))void this.refresh(source);}}
  private async refresh(source:CatalogueSource){
    this.pending.add(source);const old=this.values.get(source);this.emit({...old,source,rows:old?.rows??[],at:old?.at??0,state:'loading'});
    const abort=new AbortController(),timer=setTimeout(()=>abort.abort(),90_000);
    try{let rows:Listing[]=[];
      for(let attempt=0;attempt<3;attempt++){
        try{rows=await discover(source,abort.signal,rows=>{const combined=[...new Map([...(old?.rows??[]),...rows].map(row=>[row.id,row])).values()];const update:CatalogueUpdate={source,rows:combined,state:'loading',at:old?.at??0};this.values.set(source,update);this.emit(update);});break;}
        catch(error){if(attempt===2||abort.signal.aborted||error instanceof PartialCatalogueError)throw error;const delay=Math.max(1000*2**attempt,error instanceof PublicDataError?error.retryAfter:0);if(delay>30000)throw error;await new Promise(resolve=>setTimeout(resolve,delay));}
      }
      const update:CatalogueUpdate={source,rows,state:'ready',at:Date.now()};this.values.set(source,update);this.successful.set(source,update);this.emit(update);}
    catch(error){this.retryAt.set(source,Date.now()+Math.max(30_000,error instanceof PublicDataError?error.retryAfter:0));const retained=this.values.get(source)??old;this.emit({source,rows:retained?.rows??[],at:retained?.at??0,state:retained?'stale':'failed',error:error instanceof Error?error.message:String(error)});}
    finally{clearTimeout(timer);this.pending.delete(source);}
  }
}
