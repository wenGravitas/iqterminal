import { describe, expect, it } from 'vitest';
import {
  TYPOGRAPHY_DEFAULT, TYPOGRAPHY_FONTS, chartAxisFontSize, interfaceFontFamily,
  marketFontFamily, marketFontSize, typographyCss, typographyFont, typographyPreference,
} from '../src/typography';

describe('typography preference', () => {
  it('preserves the existing default stack and sizes for missing or invalid documents', () => {
    expect(typographyPreference(null)).toEqual(TYPOGRAPHY_DEFAULT);
    expect(typographyPreference({ interfaceFont: 'unknown', interfaceSize: 99, marketFont: 'unknown', marketSize: 1 })).toEqual({
      ...TYPOGRAPHY_DEFAULT, interfaceSize: 18, marketSize: 10,
    });
  });

  it('accepts every bundled family and clamps sizes to the supported range', () => {
    for (const font of TYPOGRAPHY_FONTS) expect(typographyFont(font.id)).toMatchObject({ id: font.id, stack: font.stack });
    expect(typographyPreference({ interfaceFont: 'iosevka', interfaceSize: 14.4, marketFont: 'jetbrains-mono', marketSize: '13' })).toMatchObject({
      interfaceFont: 'iosevka', interfaceSize: 14, marketFont: 'jetbrains-mono', marketSize: 11,
    });
    expect(typographyPreference({ interfaceSize: 10, marketSize: 18 })).toMatchObject({ interfaceSize: 10, marketSize: 18 });
  });

  it('keeps interface and market data independent unless the follow toggle is set', () => {
    const independent = typographyPreference({ interfaceFont: 'terminus', interfaceSize: 14, marketFont: 'share-tech-mono', marketSize: 12 });
    expect(interfaceFontFamily(independent)).toContain('Basis Term Mono Web');
    expect(marketFontFamily(independent)).toContain('Basis Tech Mono Web');
    expect(marketFontSize(independent)).toBe(12);
    const followed = typographyPreference({ ...independent, marketFollowsInterface: true });
    expect(marketFontFamily(followed)).toBe(interfaceFontFamily(followed));
    expect(marketFontSize(followed)).toBe(14);
  });

  it('keeps each theme axis size relative to the configured market delta', () => {
    expect(chartAxisFontSize(11)).toBe(11);
    expect(chartAxisFontSize(10)).toBe(10);
  });

  it('emits stable CSS tokens for root application and renderer consumption', () => {
    const css = typographyCss({ interfaceFont: 'ibm-plex-mono', interfaceSize: 14, marketFont: 'ibm-vga', marketSize: 12, marketFollowsInterface: false });
    expect(css).toContain('--font-interface:"Basis Duo Mono Web"');
    expect(css).toContain('--font-market-data:"PxPlus IBM VGA8 Web"');
    expect(css).toContain('--font-size-interface:14px');
    expect(css).toContain('--font-size-market-data:12px');
  });
});
