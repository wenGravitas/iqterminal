import { marketFontFamily, marketFontSize } from '../typography';

let installed = false;
const explicit = new WeakSet<CanvasRenderingContext2D>();

/** Draw text with an indicator-owned font. The global typography seam leaves
 * the assignment untouched so saved per-indicator sizes/families stay explicit. */
export function setExplicitCanvasFont(context: CanvasRenderingContext2D, value: string): void {
  explicit.add(context);
  try { context.font = value; } finally { explicit.delete(context); }
}

/**
 * OpenAlgo Charts 2.6.0 has no chart-theme font-family option and hard-codes
 * `ui-sans-serif, system-ui` for axes. Route every chart canvas assignment
 * through the selected market-data family, and scale legacy monospace sizes
 * around their 11px design baseline. Custom drawing families are untouched.
 */
export function installCanvasTypography(): void {
  if (installed || typeof CanvasRenderingContext2D === 'undefined') return;
  const prototype = CanvasRenderingContext2D.prototype;
  const descriptor = Object.getOwnPropertyDescriptor(prototype, 'font');
  if (!descriptor?.get || !descriptor.set) return;
  const original = descriptor.set;
  const patched = function (this: CanvasRenderingContext2D, value: string) {
    if (explicit.has(this) || typeof value !== 'string' || !value) { original.call(this, value); return; }
    const match = /^(\s*(?:italic\s+|oblique\s+)?(?:[1-9]00\s+)?)(\d+(?:\.\d+)?)px\s+(.+)$/.exec(value);
    if (!match) { original.call(this, value); return; }
    const family = match[3]!.toLowerCase();
    const axis = family.includes('ui-sans-serif') || family.includes('system-ui');
    const monospace = family.includes('ui-monospace') || family.includes('monospace')
      || family.includes('sfmono') || family.includes('menlo') || family.includes('consolas')
      || family.includes('liberation mono') || family.includes('courier');
    if (!axis && !monospace) { original.call(this, value); return; }
    const size = Number(match[2]);
    // Axis size is driven by the chart theme so it stays explicit and theme-aware.
    const next = axis ? size : Math.round(size * marketFontSize() / 11 * 100) / 100;
    original.call(this, `${match[1]}${next}px ${marketFontFamily()}`);
  };
  Object.defineProperty(prototype, 'font', { ...descriptor, set: patched });
  installed = true;
}
