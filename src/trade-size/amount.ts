import {Decimal} from 'decimal.js';
const Exact=Decimal.clone({precision:80,rounding:Decimal.ROUND_HALF_EVEN});
/** Presentation arithmetic over validated minute or execution-derived values.
 * The latter use canonical Decimal exponent notation for very small amounts.
 * Source ingestion/classification retains its existing stricter validators. */
export function tsizeDisplayAmount(value:string){return new Exact(value).toFixed();}
export function tsizeDisplayAdd(left:string,right:string,subtract=false){const a=new Exact(left);return (subtract?a.sub(right):a.add(right)).toString();}
