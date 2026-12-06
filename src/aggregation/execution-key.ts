/** Leave Float64 headroom for fractional geometry, not just integer ordering.
 * Below 2^40, a 1/256-bar offset survives even between adjacent integer keys. */
export const EVENT_POSITION_MAX=2**40-1;
/** Canonical source adapters must supply exact, safely representable ordering
 * keys. Never round a larger venue identifier into a chart coordinate. */
export function executionPosition(firstExecution:unknown):number {
 if(typeof firstExecution!=='string')throw Error('Missing execution position');
 const sequence=firstExecution.slice(firstExecution.lastIndexOf(':')+1);
 if(!/^[1-9]\d{0,15}$/.test(sequence))throw Error('Invalid execution position');
 const position=Number(sequence);if(!Number.isSafeInteger(position)||position>EVENT_POSITION_MAX)throw Error('Unsafe execution position');return position;
}
