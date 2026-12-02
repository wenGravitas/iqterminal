/** Renderer vocabulary shared with settings adapters; no DOM or feed ownership. */
export type PlotLineStyle = 'solid' | 'dashed' | 'dotted';
export const plotLineStyle = (value: unknown): PlotLineStyle => value === 'dashed' || value === 'dotted' ? value : 'solid';
export const plotLineDash = (style: PlotLineStyle, scale = 1) => style === 'dashed' ? [6 * scale, 4 * scale] : style === 'dotted' ? [1 * scale, 3 * scale] : [];
/** Series IDs are data keys, including names such as "constructor". */
export function ownPlotValue<T>(record:Record<string,T>|undefined,key:string):T|undefined{return record&&Object.hasOwn(record,key)?record[key]:undefined;}
