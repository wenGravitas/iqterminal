import { TSIZE_DEFAULT_BOUNDARIES, tsizeBoundaries, type TSizeMode } from './core';
export const TSIZE_ID = 'native.trade-size';
export interface TSizeSettings {
  mode: TSizeMode; classification: 'fixed' | 'custom'; boundaries: string[];
  minimum: number; minimumCount: number; groups: boolean[];
  buyColor: string; sellColor: string; backgroundColor: string; borderColor: string;
  opacity: number; sensitivity: number; shading: boolean;
  normalization: 'column' | 'row-visible' | 'visible' | 'fixed'; fixedMaximum: number;
  showValues: boolean; fontSize: number; compact: boolean; textColor: string; autoContrast: boolean;
}
const bounded = (value: unknown, fallback: number, min: number, max: number) => typeof value === 'number' && Number.isFinite(value) ? Math.max(min, Math.min(max, value)) : fallback;
const color = (value: unknown) => typeof value === 'string' && /^#(?:[\da-f]{3}|[\da-f]{6})$/i.test(value) ? value : '';
export function tsizeSettings(value: unknown): TSizeSettings {
  const v = value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
  return {
    mode: ['delta', 'bid-ask', 'volume', 'count'].includes(String(v.mode)) ? v.mode as TSizeMode : 'delta',
    classification: v.classification === 'custom' ? 'custom' : 'fixed',
    // Preserve invalid saved custom values for repair rather than silently
    // classifying the retained series under different boundaries.
    boundaries: Array.isArray(v.boundaries) ? v.boundaries.slice(0, 7).map(value => String(value).slice(0, 64)) : [...TSIZE_DEFAULT_BOUNDARIES],
    minimum: bounded(v.minimum, 50000, 0, 1e15), minimumCount: Math.floor(bounded(v.minimumCount, 0, 0, 1e9)),
    groups: Array.from({ length: 7 }, (_, i) => v[`group${i + 1}`] !== undefined ? v[`group${i + 1}`] !== false : !Array.isArray(v.groups) || v.groups[i] !== false),
    buyColor: color(v.buyColor), sellColor: color(v.sellColor), backgroundColor: color(v.backgroundColor), borderColor: color(v.borderColor),
    opacity: bounded(v.opacity, .9, .05, 1), sensitivity: bounded(v.sensitivity, 1, .2, 4), shading: v.shading !== false,
    normalization: ['column', 'row-visible', 'visible', 'fixed'].includes(String(v.normalization)) ? v.normalization as TSizeSettings['normalization'] : 'column',
    fixedMaximum: bounded(v.fixedMaximum, 1000000, 1, 1e18), showValues: v.showValues !== false,
    fontSize: Math.round(bounded(v.fontSize, 10, 8, 16)), compact: v.compact !== false, textColor: color(v.textColor), autoContrast: v.autoContrast !== false,
  };
}
export function tsizeValues(value: unknown): Record<string, unknown> {
  const s = tsizeSettings(value); return { ...s, ...Object.fromEntries(s.groups.map((visible, i) => [`group${i + 1}`, visible])) };
}
export function tsizeClassification(s: TSizeSettings) { return tsizeBoundaries(s.classification === 'custom' ? s.boundaries : undefined); }
