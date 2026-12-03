import { describe, expect, it } from 'vitest';
import { orderWallTooltipPosition } from '../src/order-walls-tooltip';

describe('wall tooltip placement', () => {
  const card = { width: 280, height: 200 }, bounds = { width: 900, height: 600 };
  it('sits beside the wall and flips to the left at the right edge', () => {
    expect(orderWallTooltipPosition({ x: 200, y: 300 }, card, bounds)).toEqual({ left: 212, top: 200 });
    expect(orderWallTooltipPosition({ x: 800, y: 300 }, card, bounds)).toEqual({ left: 508, top: 200 });
  });
  it('keeps the full card inside top, bottom and narrow chart edges', () => {
    expect(orderWallTooltipPosition({ x: 200, y: 0 }, card, bounds).top).toBe(4);
    expect(orderWallTooltipPosition({ x: 200, y: 600 }, card, bounds).top).toBe(396);
    expect(orderWallTooltipPosition({ x: 160, y: 80 }, card, { width: 300, height: 240 })).toEqual({ left: 4, top: 4 });
  });
});
