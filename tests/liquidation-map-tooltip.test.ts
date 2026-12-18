import { expect, test } from 'vitest';
import { exposureSummary } from '../src/liquidation-map/chart';
import { estimatedOiPreset, mapSettings, type MapCell, type MapColumn } from '../src/liquidation-map/model';
import { tooltipExposure } from '../src/liquidation-map/tooltip';

const base: MapCell = {
    venue:'binance', low:100, high:125, quote:'USDT', nativePrice:110, quantity:2,
    side:'long', kind:'estimated', scenario:'oi-L10', leverage:10,
    modelVersion:'estimated-oi-v1:'+'a'.repeat(64), riskVersion:'fixture',
};
const column: MapColumn = { at:1, availableAt:1, revision:1, quality:[], cells:[
    base,
    {...base, low:125, high:150, side:'short', quantity:1, nativePrice:130},
    {...base, leverage:25, scenario:'oi-L25', quantity:3},
    {...base, low:150, high:175, quantity:100},
] };

test('hover groups only the selected price band by leverage in the active display unit',()=>{
    const settings=estimatedOiPreset();
    const {venues,total}=tooltipExposure(column,settings,'USDT',100,150);
    expect(total).toBe(680);
    expect(total).toBe(exposureSummary(column,settings,'USDT',100,150).mean);
    expect(venues.get('binance')).toEqual({total:680,levels:new Map([[10,350],[25,330]])});
    const filtered=tooltipExposure(column,{...settings,units:'BTC',shorts:false,leverage:[10]},'USDT',100,150);
    expect(filtered.venues.get('binance')).toEqual({total:2,levels:new Map([[10,2]])});
});

test('preserves alternative scenario weights, missing scenarios and unknown leverage per exchange',()=>{
    const alt={...base,modelVersion:'alternative',scenario:'a'};
    const mixed: MapColumn={...column,scenarioCatalog:[
        {venue:'binance',id:'a',leverage:10},{venue:'binance',id:'b',leverage:25},
        {venue:'binance',id:'c',leverage:25},
    ],cells:[alt,{...alt,scenario:'b',leverage:25,quantity:4},
        {...base,venue:'hyperliquid',kind:'observed',leverage:null,quantity:5}]};
    const settings=mapSettings({venues:['binance','hyperliquid'],units:'BTC'});
    const {venues,total}=tooltipExposure(mixed,settings,'USDT',100,150);
    expect(venues.get('binance')).toEqual({total:2,levels:new Map([[10,2/3],[25,4/3]])});
    expect(venues.get('hyperliquid')).toEqual({total:5,levels:new Map([[null,5]])});
    expect(total).toBe(exposureSummary(mixed,settings,'USDT',100,150).mean);
});
