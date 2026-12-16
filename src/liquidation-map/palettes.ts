export type ExposurePalette = 'heat' | 'spectrum' | 'amber' | 'blue';
const stops: Record<ExposurePalette, number[][]> = {
  heat: [[13,23,76],[15,63,188],[0,167,196],[0,206,117],[239,229,28],[255,109,24],[255,29,53]],
  spectrum: [[0,205,245],[0,225,145],[225,235,20],[245,45,20]],
  amber: [[54,40,24],[115,76,31],[187,129,48],[249,214,130]],
  blue: [[21,35,57],[39,80,125],[76,145,184],[174,225,234]],
};
export const exposurePaletteName = (value: unknown): ExposurePalette => value === 'heat' || value === 'amber' || value === 'blue' ? value : 'spectrum';
export function exposureColor(t: number, name: ExposurePalette = 'spectrum') {
  const colors=stops[name],v=Math.max(0,Math.min(.999,t))*(colors.length-1),i=Math.floor(v),f=v-i;
  return `rgb(${colors[i]!.map((x,k)=>Math.round(x+(colors[i+1]![k]!-x)*f)).join(',')})`;
}
const palettes = Object.fromEntries(Object.keys(stops).map(name=>[name,Array.from({length:128},(_,i)=>exposureColor(i/127,name as ExposurePalette))])) as Record<ExposurePalette,string[]>;
export const exposurePalette = (name: ExposurePalette) => palettes[name];
export const exposureGradient = (name: ExposurePalette) => `linear-gradient(to right,${stops[name].map(c=>`rgb(${c.join(',')})`).join(',')})`;
