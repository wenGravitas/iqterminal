import {test,expect} from 'vitest';
import {heatmapCoverage} from '../src/liquidation-map/tile-coverage';
import type {HeatmapManifestView} from '../src/liquidation-map/tile-client';
const manifest=(coverage:Array<{from:number;to:number}>)=>({coverage} as HeatmapManifestView);
test('empty successful metadata does not imply coverage',()=>{expect(heatmapCoverage(manifest([]),10,30)).toEqual({covered:0,gaps:[{from:10,to:30}],complete:false});});
test('adjacent coverage joins and unavailable remainder remain exact',()=>{expect(heatmapCoverage(manifest([{from:0,to:15},{from:15,to:20},{from:25,to:50}]),10,40)).toEqual({covered:25,gaps:[{from:20,to:25}],complete:false});expect(heatmapCoverage(manifest([{from:0,to:15},{from:15,to:40}]),10,30).complete).toBe(true);});
