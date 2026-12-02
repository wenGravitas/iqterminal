import type { Interval } from '../feed/protocol';
import type { ChartSettingField } from './schema';
import { timeframeControl } from './timeframe-control';
import { parseTimeframeVisibility } from './timeframe-visibility';
export function indicatorVisibilityField(interval: Interval): ChartSettingField {
  return { key: '$timeframes', label: 'Timeframe visibility', kind: 'custom', tab: 'Visibility', impact: 'lifecycle',
    custom: (value, changed) => timeframeControl(value, changed, interval),
    validate: value => { try { parseTimeframeVisibility(value); } catch (error) { return (error as Error).message; } },
  };
}
