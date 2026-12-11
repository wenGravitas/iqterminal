/** Optional page-owned numeric accumulator. Never allocates a trace object per execution. */
export interface KernelTiming {normalizationMs:number;normalizations:number;failures:number;clock:()=>number}
export let kernelTiming:KernelTiming|undefined;
export function setKernelTiming(value:KernelTiming|undefined){const previous=kernelTiming;kernelTiming=value;return previous;}
export function kernelStart(){try{return kernelTiming?.clock();}catch{if(kernelTiming)kernelTiming.failures++;return undefined;}}
export function kernelEnd(start:number|undefined){if(!kernelTiming||start===undefined)return;try{const elapsed=kernelTiming.clock()-start;if(!Number.isFinite(elapsed)||elapsed<0)throw Error();kernelTiming.normalizationMs+=elapsed;kernelTiming.normalizations++;}catch{kernelTiming.failures++;}}
