import Decimal from 'decimal.js';
export interface LighterBbo {bid:string;ask:string;nonce:number}
/** Exact native nonce chain; last validated book remains resident after rejected input. */
export class LighterQuoteBook {
  private bids=new Map<string,string>();private asks=new Map<string,string>();private nonce:number|null=null;
  constructor(readonly marketId:number,private readonly limit=8192){}
  clear(){this.bids.clear();this.asks.clear();this.nonce=null;}
  /** Bounded exact native depth; truncation never implies complete exchange coverage. */
  depth(rows=100){
    if(!Number.isSafeInteger(rows)||rows<1||rows>250)throw Error('Lighter depth projection row bound');
    if(this.nonce===null)return null;
    const side=(levels:Map<string,string>,descending:boolean)=>[...levels].sort((a,b)=>new Decimal(a[0]).cmp(b[0])*(descending?-1:1)).slice(0,rows).map(([price,size])=>({price,size}));
    return {nativeMarketId:this.marketId,nonce:this.nonce,bids:side(this.bids,true),asks:side(this.asks,false),bidTruncated:this.bids.size>rows,askTruncated:this.asks.size>rows,complete:false as const};
  }
  apply(message:unknown):LighterBbo|null {
    if(!message||typeof message!=='object')throw Error('Malformed Lighter order book message');
    const m=message as Record<string,any>;
    if(m.channel!==`order_book:${this.marketId}`)throw Error('Lighter order book native market mismatch');
    const snapshot=m.type==='subscribed/order_book';if(!snapshot&&m.type!=='update/order_book')throw Error('Unsupported Lighter order book event');
    const book=m.order_book;
    if(!book||![0,200].includes(book.code)||!Number.isSafeInteger(book.nonce)||book.nonce<0||!Number.isSafeInteger(book.begin_nonce)||book.begin_nonce<0)throw Error('Lighter order book sequence unavailable');
    if(snapshot&&this.nonce!==null&&book.nonce<=this.nonce)return null;
    if(!snapshot){
      if(this.nonce===null)throw Error('Lighter order book requires a snapshot');
      if(book.nonce<=this.nonce)return null;
      if(book.begin_nonce!==this.nonce)throw Error('Lighter order book sequence gap');
    }
    const bids=snapshot?new Map<string,string>():new Map(this.bids),asks=snapshot?new Map<string,string>():new Map(this.asks);
    for(const [name,levels] of [['bids',bids],['asks',asks]] as const){
      const rows=book[name];if(!Array.isArray(rows)||rows.length>this.limit)throw Error('Lighter order book level limit exceeded');
      for(const row of rows){
        if(!row||typeof row.price!=='string'||typeof row.size!=='string'||row.price.length>48||row.size.length>48||!/^\d+(?:\.\d+)?$/.test(row.price)||!/^\d+(?:\.\d+)?$/.test(row.size))throw Error('Malformed Lighter order book level');
        const price=new Decimal(row.price),size=new Decimal(row.size);if(price.lte(0)||size.lt(0)||!price.isFinite()||!size.isFinite())throw Error('Invalid Lighter order book level');
        const key=price.toFixed();if(size.isZero())levels.delete(key);else levels.set(key,size.toFixed());
      }
    }
    if(bids.size+asks.size>this.limit)throw Error('Lighter resident order book limit exceeded');
    let bid:string|null=null,ask:string|null=null;
    for(const price of bids.keys())if(bid===null||new Decimal(price).gt(bid))bid=price;
    for(const price of asks.keys())if(ask===null||new Decimal(price).lt(ask))ask=price;
    if(!bid||!ask||new Decimal(bid).gt(ask))throw Error('Lighter execution book is empty or crossed');
    this.bids=bids;this.asks=asks;this.nonce=book.nonce;return {bid,ask,nonce:book.nonce};
  }
}
