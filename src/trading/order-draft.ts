import type {EntryControl} from './foundation/entry-plan';
import {validateOrderEditSource,type OrderEdit} from './order-modification';
import type {VenueOrder} from './foundation/domain';
import Decimal from 'decimal.js';
import {accountScope, type BaseAsset, type ExecutionAccount, type ExecutionQuote, type ExecutionSnapshot, type InstrumentSpec, type TradePlan} from './foundation/domain';
import {previewAllocation, quantizeSize, validateInstrumentOrder} from './foundation/risk';

export type ProtectionUnit='price'|'cash'|'percent';
export interface DraftProtection {enabled:boolean;unit:ProtectionUnit;value:string}
export type DraftInstrument=Pick<InstrumentSpec,'venue'|'environment'|'base'|'quote'|'payoff'|'marketId'> & {product:'perpetual'};
export interface OrderDraft {
  entryMode:'draft'|'manage';orderEdit:{order:VenueOrder;values:OrderEdit}|null;generation:number;revision:number;account:ExecutionAccount|null;base:BaseAsset;instrument:DraftInstrument|null;
  side:'buy'|'sell';kind:'limit'|'market';price:string;size:string;
  sizing:'base'|'notional'|'fixed-cash'|'equity-percent';slippageBps:string;postOnly:boolean;
  stop:DraftProtection;target:DraftProtection;
}
export interface DraftData {entryControl?:EntryControl;snapshot:ExecutionSnapshot;spec:InstrumentSpec;quote:ExecutionQuote}
export interface DraftPreview {
  entry:string|null;size:string|null;stop:string|null;target:string|null;
  notional:string|null;margin:string|null;loss:string|null;reward:string|null;fees:string|null;
  quoteFresh:boolean;errors:string[];
}
const blank=():Omit<OrderDraft,'generation'|'revision'|'account'|'base'|'instrument'>=>({entryMode:'draft',orderEdit:null,side:'buy',kind:'limit',price:'',size:'',sizing:'base',slippageBps:'50',postOnly:false,stop:{enabled:false,unit:'price',value:''},target:{enabled:false,unit:'price',value:''}});
function positive(value:string){if(!/^(?:\d+\.?\d*|\.\d+)$/.test(value)||value.length>64)throw Error('Enter an ordinary positive decimal amount');const d=new Decimal(value);if(!d.isFinite()||d.lte(0))throw Error('Enter a positive amount');return d;}
export function draftPrice(value:Decimal.Value,spec:InstrumentSpec){
  let p=new Decimal(value).toDecimalPlaces(spec.priceDecimals,Decimal.ROUND_HALF_UP);
  if(spec.significantFigures!==null&&!p.isInteger())p=p.toSignificantDigits(spec.significantFigures,Decimal.ROUND_HALF_UP);
  if(!p.isFinite()||p.lte(0))throw Error('Price must be positive');return p.toFixed();
}
function protectionPrice(p:DraftProtection,entry:Decimal,size:Decimal|null,side:OrderDraft['side'],stop:boolean,spec:InstrumentSpec):string|null{
  if(!p.enabled)return null;
  const value=positive(p.value);
  if(p.unit==='price')return draftPrice(value,spec);
  if(p.unit==='cash'&&!size)throw Error('Enter a size before setting a USDC stop or target');
  const distance=p.unit==='cash'?value.div(size!):entry.mul(value).div(100);
  return draftPrice(entry.plus(distance.mul((side==='buy'?-1:1)*(stop?1:-1))),spec);
}
/** Pure projection is shared by panel, overlay and confirmation. It never dispatches. */
export function projectDraft(draft:OrderDraft,data:DraftData|null,now=Date.now()):DraftPreview{
  const result:DraftPreview={entry:null,size:null,stop:null,target:null,notional:null,margin:null,loss:null,reward:null,fees:null,quoteFresh:false,errors:[]};
  if(!draft.account||!data){result.errors.push('Select an account and load its execution market');return result;}
  const {spec,quote,snapshot}=data,account=draft.account;
  try{
    if(accountScope(account)!==snapshot.scope||account.id!==snapshot.accountId||snapshot.environment!==account.environment||snapshot.venue!==account.identity.venue||account.identity.venue!==spec.venue||account.environment!==spec.environment||spec.base!==draft.base||quote.venue!==spec.venue||quote.environment!==spec.environment||quote.base!==spec.base)throw Error('Execution account or native market identity changed');
    if(!draft.instrument||draft.instrument.marketId!==spec.marketId||draft.instrument.venue!==spec.venue||draft.instrument.environment!==spec.environment||draft.instrument.base!==spec.base||draft.instrument.quote!==spec.quote||draft.instrument.payoff!==spec.payoff||draft.instrument.product!=='perpetual')throw Error('Draft native instrument does not match execution data');
    const bid=positive(quote.bid),ask=positive(quote.ask);if(bid.gt(ask))throw Error('Execution bid/ask is crossed');
    result.quoteFresh=Number.isFinite(quote.asOf)&&now>=quote.asOf&&now-quote.asOf<=5000;
    result.entry=draft.kind==='market'?(draft.side==='buy'?ask:bid).toFixed():draft.price?draft.price:draftPrice(bid.plus(ask).div(2),spec);
    const entry=positive(result.entry);
    const riskBased=draft.sizing==='fixed-cash'||draft.sizing==='equity-percent';
    let size:Decimal|null=null;
    if(riskBased){
      if(!draft.stop.enabled)throw Error('Risk sizing requires a stop');
      if(draft.stop.unit==='cash')throw Error('Risk sizing needs an independent stop price or percentage distance');
      result.stop=protectionPrice(draft.stop,entry,null,draft.side,true,spec);
      const plan:TradePlan={id:'ticket-preview',version:draft.revision,base:draft.base,side:draft.side,entry:result.entry,stop:result.stop!,risk:{mode:draft.sizing as 'fixed-cash'|'equity-percent',value:draft.size},stopMode:'absolute',targets:[],stopPercent:'100',slippageBps:draft.slippageBps,maxDriftBps:'1000',maxDelayMs:5000,createdAt:now};
      const allocation=previewAllocation(account,snapshot,spec,quote,plan,[],now);
      if(allocation.status!=='ready')throw Error(allocation.reasons.join('; '));
      size=new Decimal(allocation.size);result.fees=allocation.estimatedFees;
    }else if(draft.size){
      size=new Decimal(quantizeSize((draft.sizing==='notional'?positive(draft.size).div(entry):positive(draft.size)).toFixed(),spec));
    }
    result.size=size?.toFixed()??null;
    result.stop=protectionPrice(draft.stop,entry,size,draft.side,true,spec);
    result.target=protectionPrice(draft.target,entry,size,draft.side,false,spec);
    if(result.stop&&(draft.side==='buy'?new Decimal(result.stop).gte(entry):new Decimal(result.stop).lte(entry)))throw Error('Stop must be on the loss side of entry');
    if(result.target&&(draft.side==='buy'?new Decimal(result.target).lte(entry):new Decimal(result.target).gte(entry)))throw Error('Target must be on the profit side of entry');
    if(size){
      validateInstrumentOrder(size.toFixed(),result.entry,spec);
      result.notional=size.mul(entry).toFixed();
      const leverage=Decimal.min(positive(account.policy.maxLeverage),positive(spec.maxLeverage),positive(snapshot.leverageByInstrument?.[draft.base]??'1'));
      result.margin=new Decimal(result.notional).div(leverage).toFixed();
      if(result.stop)result.loss=size.mul(entry.minus(result.stop).abs()).toFixed();
      if(result.target)result.reward=size.mul(entry.minus(result.target).abs()).toFixed();
      if(new Decimal(result.margin).gt(snapshot.availableMargin))result.errors.push('Insufficient available margin');
      if(new Decimal(result.notional).plus(snapshot.grossNotional).gt(account.policy.maxGrossNotional))result.errors.push('Account notional limit exceeded');
    }else result.errors.push('Enter an order size');
    if(!result.quoteFresh)result.errors.push('Execution quote is stale; wait for a fresh bid and ask');
    if(!snapshot.ordersComplete)result.errors.push('Authenticated working-order reconciliation required');
    if(!Number.isFinite(snapshot.asOf)||now<snapshot.asOf||now-snapshot.asOf>15000)result.errors.push('Account snapshot is stale');
  }catch(error){result.errors.push(error instanceof Error?error.message:'Draft inputs unavailable');}
  return result;
}

/** One controller-owned draft. Context changes discard executable input, never re-route it. */
export class OrderDraftStore {
  private value:OrderDraft={...blank(),generation:0,revision:0,account:null,base:'BTC',instrument:null};
  private dataValue:DraftData|null=null;
  private hadExposure=false;
  private exposureAsOf=0;
  private listeners=new Set<()=>void>();
  get state():OrderDraft{return structuredClone(this.value);}
  get data():DraftData|null{return this.dataValue;}
  get preview(){return projectDraft(this.value,this.dataValue);}
  subscribe(listener:()=>void){this.listeners.add(listener);listener();return()=>this.listeners.delete(listener);}
  refresh(){this.emit();}
  private emit(){for(const listener of this.listeners)listener();}
  select(account:ExecutionAccount|null,base:BaseAsset='BTC'){this.hadExposure=false;this.exposureAsOf=0;this.value={...blank(),generation:this.value.generation+1,revision:0,account:account?structuredClone(account):null,base,instrument:null};this.dataValue=null;this.emit();return this.value.generation;}
  updateData(generation:number,data:DraftData){
    if(generation!==this.value.generation||!this.value.account)return false;
    const a=this.value.account;
    if(data.snapshot.accountId!==a.id||data.snapshot.scope!==accountScope(a)||data.snapshot.environment!==a.environment||data.snapshot.venue!==a.identity.venue||data.spec.environment!==a.environment||data.spec.venue!==a.identity.venue||data.spec.base!==this.value.base||!Number.isSafeInteger(data.spec.marketId))throw Error('Execution data identity mismatch');
    if(data.spec.quote!=='USDC'||data.spec.payoff!=='linear'||data.spec.marketId<0)throw Error('Unsupported execution product');
    if(data.quote.venue!==a.identity.venue||data.quote.environment!==a.environment||data.quote.base!==this.value.base)throw Error('Execution quote identity mismatch');
    if(this.value.instrument&&this.value.instrument.marketId!==data.spec.marketId)throw Error('Native execution market changed; select the instrument again');
    const {venue,environment,base,quote,payoff,marketId}=data.spec;
    this.value={...this.value,instrument:{venue,environment,base,quote,payoff,marketId,product:'perpetual'}};
    const snapshot=data.snapshot,now=Date.now();
    if(snapshot.ordersComplete&&snapshot.permission!=='simulated'&&Number.isFinite(snapshot.asOf)&&snapshot.asOf<=now&&snapshot.asOf>=this.exposureAsOf&&now-snapshot.asOf<=15000){
      const exposure=snapshot.positions.some(p=>p.symbol===base&&p.nativeMarketId===marketId&&p.productKind==='perp'&&new Decimal(p.size).isFinite()&&!new Decimal(p.size).isZero())
        ||snapshot.orders.some(o=>o.accountId===a.id&&o.symbol===base&&o.nativeMarketId===marketId&&o.productKind==='perp'&&!o.reduceOnly&&['open','pending','in-progress'].includes(o.status));
      if(exposure&&!this.hadExposure&&this.value.entryMode==='draft')this.value={...this.value,entryMode:'manage',revision:this.value.revision+1};
      this.hadExposure=exposure;this.exposureAsOf=snapshot.asOf;
    }
    this.dataValue=structuredClone(data);this.emit();return true;
  }
  updateQuote(generation:number,marketId:number,quote:ExecutionQuote){
    if(generation!==this.value.generation||!this.dataValue||this.value.instrument?.marketId!==marketId)return false;
    const spec=this.dataValue.spec;
    if(quote.venue!==spec.venue||quote.environment!==spec.environment||quote.base!==spec.base)throw Error('Execution quote identity mismatch');
    this.dataValue={...this.dataValue,quote:{...quote}};this.emit();return true;
  }
  startNewEntry(){if(!this.value.account)return;this.value={...this.value,...blank(),orderEdit:this.value.orderEdit,revision:this.value.revision+1};this.emit();}
  edit(patch:Partial<Pick<OrderDraft,'side'|'kind'|'price'|'size'|'sizing'|'slippageBps'|'postOnly'|'stop'|'target'>>){if(this.value.entryMode!=='draft'&&Object.keys(patch).some(key=>key!=='slippageBps'))return;this.value={...this.value,...structuredClone(patch),revision:this.value.revision+1};this.emit();}
  editOrder(order:VenueOrder,patch:Partial<OrderEdit>){
    if(!this.value.account||!this.dataValue)throw Error('Select an execution account first');
    const existing=this.value.orderEdit,original=existing?.order.orderId===order.orderId&&existing.order.nativeMarketId===order.nativeMarketId?existing.order:order;
    validateOrderEditSource(this.value.account,this.dataValue,original);
    const values={...(existing?.order===original?existing.values:{size:order.size,price:order.price,...(order.triggerPrice===undefined?{}:{triggerPrice:order.triggerPrice})}),...patch};
    this.value={...this.value,orderEdit:{order:structuredClone(original),values},revision:this.value.revision+1};this.emit();
  }
  discardOrderEdit(){if(this.value.orderEdit){this.value={...this.value,orderEdit:null,revision:this.value.revision+1};this.emit();}}
  restoreOrderEdit(value:OrderDraft['orderEdit'],generation:number,revision:number){if(this.value.generation!==generation||this.value.revision!==revision)return false;this.value={...this.value,orderEdit:structuredClone(value),revision:this.value.revision+1};this.emit();return true;}
  dragOrder(order:VenueOrder,price:number){if(!this.dataValue||!Number.isFinite(price)||price<=0)return false;try{this.editOrder(order,{[order.triggerPrice===undefined?'price':'triggerPrice']:draftPrice(price,this.dataValue.spec)});return true;}catch{return false;}}
  drag(level:'entry'|'stop'|'target',price:number){
    if(this.value.entryMode!=='draft')return false;
    const data=this.dataValue,preview=this.preview;if(!data||!preview.entry||!Number.isFinite(price)||price<=0)return false;
    if(level==='entry'){if(this.value.kind!=='limit')return false;this.edit({price:draftPrice(price,data.spec)});return true;}
    const protection=this.value[level];if(!protection.enabled)return false;
    const snapped=new Decimal(draftPrice(price,data.spec)),entry=new Decimal(preview.entry);
    const lossDirection=(this.value.side==='buy'?-1:1)*(level==='stop'?1:-1),distance=snapped.minus(entry).mul(lossDirection);
    if(distance.lte(0))return false;
    let value=snapped.toFixed();
    if(protection.unit==='percent')value=distance.div(entry).mul(100).toFixed();
    if(protection.unit==='cash'){if(!preview.size)return false;value=distance.mul(preview.size).toFixed();}
    this.edit({[level]:{...protection,value}});return true;
  }
}
