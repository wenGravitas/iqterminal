import type { ChartSettingField } from './schema';
import { timeframeControl } from './timeframe-control';
import { parseTimeframeVisibility,type VisibilityInterval } from './timeframe-visibility';
export function indicatorVisibilityField(interval: VisibilityInterval): ChartSettingField {
  return { key: '$timeframes', label: 'Timeframe visibility', kind: 'custom', tab: 'Visibility', impact: 'lifecycle',
    custom: (value, changed) => timeframeControl(value, changed, interval),
    validate: value => { try { parseTimeframeVisibility(value); } catch (error) { return (error as Error).message; } },
  };
}
