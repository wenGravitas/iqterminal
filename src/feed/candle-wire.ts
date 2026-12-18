import type { ResidentBudget } from '../chart/resident-budget';
import type { Candle, Event } from './protocol';

const stride = 8;
type Snapshot = Extract<Event, {type:'snapshot'|'patch'}>;
export type PackedSnapshot = Omit<Snapshot,'candles'|'type'> & {type:'snapshot'; candles:Float64Array};

// Only ordinary OHLCV snapshots fit this layout. A candle carrying ANY
// additional fields (including new coverage evidence) uses structured clone.
export function transferSnapshot(event: Snapshot, budget: ResidentBudget, send: (packet:PackedSnapshot, buffers:ArrayBuffer[])=>void) {
  const rows = event.candles;
  if (event.type !== 'snapshot' || rows.length < 256 || rows.length > 5000) return false;
  const lease = budget.reserve(rows.length * stride * Float64Array.BYTES_PER_ELEMENT, 'transfer', 'time-candles');
  if (!lease) return false;
  try {
    const candles = packTimeCandles(rows);
    if (!candles) return false;
    send({...event,type:'snapshot',candles}, [candles.buffer]);
    return true;
  } finally {
    // Successful postMessage transfers ownership synchronously.
    lease.release();
  }
}

function packTimeCandles(rows: readonly Candle[]) {
  const values = new Float64Array(rows.length * stride);
  let i = 0;
  for (const row of rows) {
    if (Object.getPrototypeOf(row) !== Object.prototype || Object.keys(row).length !== stride || typeof row.closed !== 'boolean'
      || typeof row.t !== 'number' || typeof row.o !== 'number' || typeof row.h !== 'number'
      || typeof row.l !== 'number' || typeof row.c !== 'number' || typeof row.v !== 'number'
      || typeof row.revision !== 'number') return;
    values[i++] = row.t;
    values[i++] = row.o;
    values[i++] = row.h;
    values[i++] = row.l;
    values[i++] = row.c;
    values[i++] = row.v;
    values[i++] = row.revision;
    values[i++] = Number(row.closed);
  }
  return values;
}

export function unpackSnapshot(event: Snapshot | PackedSnapshot): Snapshot {
  const values = event.candles;
  if (!(values instanceof Float64Array)) return event as Snapshot;
  if (!values.length || values.length % stride || values.length > 5000 * stride)
    throw Error('Invalid candle snapshot length');
  const candles: Candle[] = [];
  for (let i = 0; i < values.length; i += stride) {
    const closed = values[i+7];
    if (closed !== 0 && closed !== 1) throw Error('Invalid candle close flag');
    candles.push({t:values[i]!,o:values[i+1]!,h:values[i+2]!,l:values[i+3]!,c:values[i+4]!,
      v:values[i+5]!,revision:values[i+6]!,closed:closed === 1});
  }
  return {...event,candles};
}
