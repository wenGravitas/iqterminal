import type { ScriptInputView } from '../scripts/host';
import type { ChartSettingField } from './schema';
const sourceLabels:Record<string,string>={open:'Open',high:'High',low:'Low',close:'Close',hl2:'High / low midpoint',hlc3:'Typical price (HLC3)',ohlc4:'OHLC average',volume:'Candle volume',iq_depth_bid_base_v1:'Bid depth · base quantity',iq_depth_ask_base_v1:'Ask depth · base quantity',iq_depth_bid_quote_v1:'Bid depth · quote notional',iq_depth_ask_quote_v1:'Ask depth · quote notional'};
/** Declared input schema only: never evaluates source or changes the revision pin. */
export function scriptSettingsFields(inputs: readonly ScriptInputView[]): ChartSettingField[] {
  return inputs.map(input => {
    const options = input.options.length ? input.options : input.kind === 'source' ? ['open','high','low','close','hl2','hlc3','ohlc4','volume','iq_depth_bid_base_v1','iq_depth_ask_base_v1','iq_depth_bid_quote_v1','iq_depth_ask_quote_v1'] : undefined;
    return { key: input.key, label: input.label, tooltip: input.tooltip, kind: options ? 'select' : input.kind === 'boolean' ? 'boolean' : input.kind === 'color' ? 'color' : typeof input.defaultValue === 'number' ? 'number' : 'text', tab: input.kind === 'color' ? 'Style' : 'Inputs',
      // Script inputs can affect arbitrary declared calculations; even a colour
      // input is committed through the sandbox host, never a runtime preview.
      impact: 'compute', defaultValue: input.defaultValue, min: input.min ?? undefined, max: input.max ?? undefined, step: input.step ?? undefined,
      options: options?.map(value => ({ value, label: sourceLabels[String(value)]??String(value) })),
    };
  });
}
