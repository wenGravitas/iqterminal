export type TypographyFontId = 'default' | 'iosevka' | 'ibm-plex-mono' | 'terminus' | 'jetbrains-mono' | 'ibm-vga' | 'share-tech-mono';

export interface TypographyPreference {
  interfaceFont: TypographyFontId;
  interfaceSize: number;
  marketFont: TypographyFontId;
  marketSize: number;
  marketFollowsInterface: boolean;
}

export interface TypographyFont {
  id: TypographyFontId;
  label: string;
  family: string;
  stack: string;
  license: string;
  source: string;
  weights: readonly number[];
}

const DEFAULT_STACK = 'ui-monospace, SFMono-Regular, Menlo, Consolas, "Liberation Mono", monospace';

export const TYPOGRAPHY_FONTS: readonly TypographyFont[] = [
  { id: 'default', label: 'Current default', family: '', stack: DEFAULT_STACK, license: 'System font', source: 'Operating-system monospace', weights: [400, 600] },
  { id: 'iosevka', label: 'Iosevka', family: 'Iosevka Web', stack: '"Iosevka Web", ui-monospace, SFMono-Regular, Menlo, Consolas, monospace', license: 'SIL Open Font License 1.1', source: 'https://github.com/be5invis/Iosevka', weights: [400, 600] },
  { id: 'ibm-plex-mono', label: 'IBM Plex Mono', family: 'Basis Duo Mono Web', stack: '"Basis Duo Mono Web", ui-monospace, SFMono-Regular, Menlo, Consolas, monospace', license: 'SIL Open Font License 1.1', source: 'https://github.com/IBM/plex', weights: [400, 600] },
  { id: 'terminus', label: 'Terminus', family: 'Basis Term Mono Web', stack: '"Basis Term Mono Web", ui-monospace, SFMono-Regular, Menlo, Consolas, monospace', license: 'SIL Open Font License 1.1', source: 'https://terminus-font.sourceforge.net/', weights: [400] },
  { id: 'jetbrains-mono', label: 'JetBrains Mono', family: 'Basis Code Mono Web', stack: '"Basis Code Mono Web", ui-monospace, SFMono-Regular, Menlo, Consolas, monospace', license: 'SIL Open Font License 1.1', source: 'https://github.com/JetBrains/JetBrainsMono', weights: [400, 600] },
  { id: 'ibm-vga', label: 'IBM VGA / PxPlus', family: 'PxPlus IBM VGA8 Web', stack: '"PxPlus IBM VGA8 Web", "Iosevka Web", ui-monospace, monospace', license: 'CC BY-SA 4.0', source: 'https://int10h.org/oldschool-pc-fonts/ (PxPlus IBM VGA8)', weights: [400] },
  { id: 'share-tech-mono', label: 'Share Tech Mono', family: 'Basis Tech Mono Web', stack: '"Basis Tech Mono Web", ui-monospace, SFMono-Regular, Menlo, Consolas, monospace', license: 'SIL Open Font License 1.1', source: 'https://github.com/google/fonts/tree/main/ofl/sharetechmono', weights: [400] },
];

const FONT_IDS = new Set<TypographyFontId>(TYPOGRAPHY_FONTS.map(font => font.id));
export const TYPOGRAPHY_STORAGE_KEY = 'basis.typography.v1';
export const TYPOGRAPHY_EVENT = 'basis-typography-change';
export const TYPOGRAPHY_DEFAULT: Readonly<TypographyPreference> = Object.freeze({ interfaceFont: 'default', interfaceSize: 11, marketFont: 'default', marketSize: 11, marketFollowsInterface: false });
const MIN_SIZE = 10;
const MAX_SIZE = 18;

export function typographyFont(id: unknown): TypographyFont {
  return TYPOGRAPHY_FONTS.find(font => font.id === id) ?? TYPOGRAPHY_FONTS[0]!;
}
export function typographyFontId(value: unknown): TypographyFontId {
  return typeof value === 'string' && FONT_IDS.has(value as TypographyFontId) ? value as TypographyFontId : 'default';
}
function size(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? Math.max(MIN_SIZE, Math.min(MAX_SIZE, Math.round(value))) : fallback;
}
export function typographyPreference(value: unknown): TypographyPreference {
  const raw = value && typeof value === 'object' ? value as Record<string, unknown> : {};
  return {
    interfaceFont: typographyFontId(raw.interfaceFont),
    interfaceSize: size(raw.interfaceSize, TYPOGRAPHY_DEFAULT.interfaceSize),
    marketFont: typographyFontId(raw.marketFont),
    marketSize: size(raw.marketSize, TYPOGRAPHY_DEFAULT.marketSize),
    marketFollowsInterface: raw.marketFollowsInterface === true,
  };
}
let sessionPreference: TypographyPreference | undefined;
export function getTypographyPreference(): TypographyPreference {
  if (sessionPreference) return sessionPreference;
  try { sessionPreference = typographyPreference(JSON.parse(localStorage.getItem(TYPOGRAPHY_STORAGE_KEY) ?? 'null')); } catch { sessionPreference = typographyPreference(null); }
  return sessionPreference;
}
export function interfaceFontFamily(preference = getTypographyPreference()): string { return typographyFont(preference.interfaceFont).stack; }
export function marketFontFamily(preference = getTypographyPreference()): string {
  return preference.marketFollowsInterface ? interfaceFontFamily(preference) : typographyFont(preference.marketFont).stack;
}
export function interfaceFontSize(preference = getTypographyPreference()): number { return preference.interfaceSize; }
export function marketFontSize(preference = getTypographyPreference()): number { return preference.marketFollowsInterface ? preference.interfaceSize : preference.marketSize; }
/** Canvas text sizes were authored around 11px. Preserve their hierarchy while
 * following the configured market-data size; explicit indicator overrides bypass this. */
export function marketFontSizeAt(offset = 0): number { return Math.max(8, Math.min(22, marketFontSize() + offset)); }
export function marketFontFamilyAt(): string { return marketFontFamily(); }
export function marketCanvasFont(size: number, weight = ''): string {
  return `${weight ? `${weight} ` : ''}${size}px ${marketFontFamily()}`;
}
/** The chart library only accepts an axis size. Keep each theme's existing
 * relative axis size and add the configured market-size delta. */
export function chartAxisFontSize(base = 11): number { return Math.max(8, Math.min(22, base + marketFontSize() - 11)); }
export function withTypography<T extends import('openalgo-charts').ChartTheme>(theme: T): T {
  return { ...theme, axisFontSize: chartAxisFontSize(theme.axisFontSize ?? 11) };
}
export function typographyCss(preference = getTypographyPreference()): string {
  return `--font-interface:${interfaceFontFamily(preference)};--font-market-data:${marketFontFamily(preference)};--font-size-interface:${preference.interfaceSize}px;--font-size-market-data:${marketFontSize(preference)}px;--font-size-interface-delta:${preference.interfaceSize - 11}px;--font-size-market-data-delta:${marketFontSize(preference) - 11}px`;
}
export function applyTypography(preference = getTypographyPreference()): void {
  sessionPreference = typographyPreference(preference);
  const root = document.documentElement;
  // Ivory/iOS keeps its native sans-serif appearance until the user chooses a
  // specific bundled interface font; Dark and Terminal retain monospace.
  const interfaceFamily = sessionPreference.interfaceFont === 'default' && root.dataset.theme === 'ios'
    ? 'var(--ios-font)' : interfaceFontFamily(sessionPreference);
  root.style.setProperty('--font-interface', interfaceFamily);
  root.style.setProperty('--font-market-data', marketFontFamily(sessionPreference));
  root.style.setProperty('--font-size-interface', `${sessionPreference.interfaceSize}px`);
  root.style.setProperty('--font-size-market-data', `${marketFontSize(sessionPreference)}px`);
  root.style.setProperty('--font-size-interface-delta', `${sessionPreference.interfaceSize - 11}px`);
  root.style.setProperty('--font-size-market-data-delta', `${marketFontSize(sessionPreference) - 11}px`);
  window.dispatchEvent(new CustomEvent<TypographyPreference>(TYPOGRAPHY_EVENT, { detail: { ...sessionPreference } }));
}
export function setTypographyPreference(value: unknown): boolean {
  const next = typographyPreference(value);
  sessionPreference = next;
  let saved = true;
  try { localStorage.setItem(TYPOGRAPHY_STORAGE_KEY, JSON.stringify(next)); } catch { saved = false; }
  applyTypography(next);
  return saved;
}
function facesFor(preference: TypographyPreference): TypographyFontId[] {
  const ids = [preference.interfaceFont, preference.marketFollowsInterface ? preference.interfaceFont : preference.marketFont];
  return [...new Set(ids)].filter(id => id !== 'default');
}
/** Load only fonts referenced by the current selection before charts measure text. */
export async function ensureTypographyFonts(preference = getTypographyPreference()): Promise<void> {
  if (typeof document === 'undefined' || !document.fonts) return;
  const tasks: Promise<unknown>[] = [];
  for (const id of facesFor(preference)) {
    const font = typographyFont(id);
    for (const weight of font.weights) tasks.push(document.fonts.load(`${weight} 12px "${font.family}"`));
  }
  await Promise.allSettled(tasks);
}
export function initializeTypography(): void {
  applyTypography(getTypographyPreference());
  window.addEventListener('storage', event => {
    if (event.key !== TYPOGRAPHY_STORAGE_KEY && event.key !== null) return;
    sessionPreference = undefined;
    const preference = getTypographyPreference();
    void ensureTypographyFonts(preference).then(() => applyTypography(preference));
  });
}
