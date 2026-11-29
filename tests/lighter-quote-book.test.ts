import {describe,it,expect} from 'vitest';
import {LighterQuoteBook} from '../src/trading/foundation/lighter-quote-book';
const message=(nonce:number,begin_nonce:number,bids:any[],asks:any[],snapshot=false)=>({type:snapshot?'subscribed/order_book':'update/order_book',channel:'order_book:1',order_book:{code:0,nonce,begin_nonce,bids,asks}});
const level=(price:string,size='1')=>({price,size});
describe('Lighter execution quote book',()=>{
 it('requires snapshot, merges deletion/replacement and ignores duplicates',()=>{
  const book=new LighterQuoteBook(1);expect(()=>book.apply(message(2,1,[],[]))).toThrow('snapshot');
  expect(book.apply(message(10,0,[level('99'),level('98')],[level('101')],true))).toEqual({bid:'99',ask:'101',nonce:10});
  expect(book.apply(message(12,10,[level('99','0'),level('98.5')],[]))).toEqual({bid:'98.5',ask:'101',nonce:12});
  expect(book.apply(message(12,10,[level('100')],[]))).toBeNull();
 });
 it('rejects sequence gaps and crossed books without replacing accepted state',()=>{
  const book=new LighterQuoteBook(1);book.apply(message(10,0,[level('99')],[level('101')],true));
  expect(()=>book.apply(message(14,12,[],[]))).toThrow('gap');
  expect(()=>book.apply(message(12,10,[level('102')],[]))).toThrow('crossed');
  expect(book.apply(message(12,10,[level('100')],[]))).toEqual({bid:'100',ask:'101',nonce:12});
 });
 it('bounds memory and refuses wrong market and malformed native values',()=>{
  const book=new LighterQuoteBook(1,2);book.apply(message(1,0,[level('99')],[level('101')],true));
  expect(()=>book.apply(message(2,1,[level('98')],[]))).toThrow('limit');
  expect(()=>book.apply({...message(2,1,[],[]),channel:'order_book:0'})).toThrow('market mismatch');
  expect(()=>book.apply(message(2,1,[level('NaN')],[]))).toThrow('Malformed');
  expect(()=>book.apply({...message(2,1,[],[]),order_book:{...message(2,1,[],[]).order_book,code:500}})).toThrow('sequence unavailable');
  book.clear();expect(()=>book.apply(message(2,1,[],[]))).toThrow('snapshot');
 });
});

it('projects exact native depth with explicit bounds, immutable ownership and no false completeness',()=>{
 const book=new LighterQuoteBook(1);expect(book.depth()).toBeNull();
 book.apply(message(10,0,[level('98','2.000000001'),level('99')],[level('102'),level('101','3')],true));
 const view=book.depth(1)!;expect(view).toMatchObject({nativeMarketId:1,nonce:10,bids:[{price:'99',size:'1'}],asks:[{price:'101',size:'3'}],bidTruncated:true,askTruncated:true,complete:false});
 view.bids[0].size='999';expect(book.depth(2)?.bids[0].size).toBe('1');expect(book.depth(2)?.bids[1].size).toBe('2.000000001');
 expect(()=>book.depth(251)).toThrow(/bound/);expect(()=>book.depth(0)).toThrow(/bound/);
 expect(()=>book.apply(message(20,18,[],[]))).toThrow(/gap/);expect(book.depth()?.nonce).toBe(10);
 book.clear();expect(book.depth()).toBeNull();
});
