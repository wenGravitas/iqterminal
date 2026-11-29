import type {VenueOrder} from './foundation/domain';
import type {IPrimitive, PrimitiveHost, PrimitiveHit, PrimitiveRenderContext} from 'openalgo-charts';
import type {OrderDraftStore} from './order-draft';
interface Line {id:string;price:number;text:string;color:string;draft:boolean;editable:boolean}
/** Uses the same controller-owned draft as the existing ticket. No transport or mutations. */
export class TradingDraftPrimitive implements IPrimitive {
  private host?:PrimitiveHost;
  constructor(private store:OrderDraftStore,private orderEditable:(order:VenueOrder)=>boolean=()=>false){}
  zOrder(){return 'top' as const;}
  attached(host:PrimitiveHost){this.host=host;}
  detached(){this.host=undefined;}
  invalidate(){this.host?.requestUpdate();}
  private lines():Line[]{
    const state=this.store.state,data=this.store.data,p=this.store.preview;if(!state.account||!data)return [];
    const venue=state.account.identity.venue==='lighter'?'Lighter':'Hyperliquid',scope=`${venue} ${state.base}`;
    const lines:Line[]=[];
    const position=data.snapshot.positions.find(p=>p.symbol===state.base&&Number(p.size)!==0&&(data.spec.venue!=='lighter'||p.nativeMarketId===data.spec.marketId&&p.productKind==='perp'));
    const orders=data.snapshot.orders.filter(o=>o.accountId===state.account!.id&&o.symbol===state.base&&o.nativeMarketId===data.spec.marketId&&o.productKind==='perp');
    if(position&&Number(position.entryPrice)>0)lines.push({id:'position',price:Number(position.entryPrice),text:`${scope} position ${position.size} · P/L ${position.unrealizedPnl}${Date.now()-data.snapshot.asOf>15_000?' · stale account':''}`,color:'#70b5cd',draft:false,editable:false});
    for(const o of orders.slice(0,128)){const proposal=state.orderEdit?.order.orderId===o.orderId&&state.orderEdit.order.nativeMarketId===o.nativeMarketId?state.orderEdit.values:null;const editable=this.orderEditable(o);lines.push({id:`order:${o.orderId}`,price:Number(o.triggerPrice??o.price),text:`${scope} ${o.nativeType?.startsWith('stop-loss')?'stop':o.nativeType?.startsWith('take-profit')?'target':o.reduceOnly?'reduce':'order'} ${o.size} #${o.orderId} · ${o.status}${!data.snapshot.ordersComplete?' · last observed / unverified':''}`,color:o.nativeType?.startsWith('stop-loss')?'#df6d72':o.nativeType?.startsWith('take-profit')?'#59b986':'#92c5cc',draft:false,editable:editable&&!proposal});
      if(proposal){const price=Number(proposal.triggerPrice??proposal.price);if(Number.isFinite(price)&&price>0)lines.push({id:`order:${o.orderId}`,price,text:`${scope} proposed edit #${o.orderId} · ${proposal.size} · not confirmed`,color:'#db9b55',draft:true,editable});}
    }
    if(state.entryMode!=='draft')return lines;
    for(const [key,color] of [['entry','#70b5cd'],['stop','#df6d72'],['target','#59b986']] as const){
      const price=p[key];if(!price||!Number.isFinite(Number(price)))continue;
      lines.push({id:key,price:Number(price),text:`${scope} draft ${key==='entry'&&state.kind==='market'?'indicative '+state.side:key}${key==='stop'&&p.loss?' · est. loss '+p.loss+' USDC':key==='target'&&p.reward?' · est. reward '+p.reward+' USDC':''}${!p.quoteFresh?' · stale quote':''}`,color,draft:true,editable:p.quoteFresh&&(key!=='entry'||state.kind==='limit')});
    }
    return lines;
  }
  hitBounds(rc:PrimitiveRenderContext){return this.lines().some(l=>l.editable)?{left:0,right:rc.plotWidth,top:0,bottom:rc.plotHeight}:null;}
  hitTest(_x:number,y:number,rc:PrimitiveRenderContext):PrimitiveHit|null{
    const scale=rc.readoutPriceScale??rc.priceScale;
    const hit=this.lines().filter(l=>l.editable).map(l=>({l,d:Math.abs(scale.priceToY(l.price)-y)})).filter(h=>h.d<=7).sort((a,b)=>a.d-b.d)[0];
    return hit?{externalId:hit.l.id.startsWith('order:')?`execution-${hit.l.id}`:`execution-draft:${hit.l.id}`,hoverKey:hit.l.id,zOrder:'top',distance:hit.d,cursor:'ns-resize',draggable:true,cancelOnEscape:true,priceScale:scale}:null;
  }
  draw(ctx:CanvasRenderingContext2D,rc:PrimitiveRenderContext){
    const scale=rc.readoutPriceScale??rc.priceScale,dpr=rc.dpr;ctx.save();ctx.beginPath();ctx.rect(0,0,rc.plotWidth*dpr,rc.plotHeight*dpr);ctx.clip();ctx.font=`${9*dpr}px ui-monospace, monospace`;ctx.textBaseline='middle';
    const labels:number[]=[];
    for(const l of this.lines()){
      const y=scale.priceToY(l.price);if(!Number.isFinite(y)||y<0||y>rc.plotHeight)continue;
      ctx.strokeStyle=l.color;ctx.lineWidth=dpr;ctx.setLineDash(l.draft?[4*dpr,3*dpr]:[]);ctx.beginPath();ctx.moveTo(0,y*dpr);ctx.lineTo(rc.plotWidth*dpr,y*dpr);ctx.stroke();
      if(labels.some(v=>Math.abs(v-y)<15))continue;labels.push(y);
      const text=`${l.text} · ${l.price}`,width=Math.min(rc.plotWidth*dpr,ctx.measureText(text).width+8*dpr),x=Math.max(0,rc.plotWidth*dpr-width),top=Math.max(0,Math.min(rc.plotHeight*dpr-15*dpr,y*dpr-7.5*dpr));
      ctx.fillStyle='#111';ctx.fillRect(x,top,width,15*dpr);ctx.fillStyle=l.color;ctx.fillText(text,x+4*dpr,top+7.5*dpr,Math.max(1,width-8*dpr));
    }ctx.restore();
  }
}
