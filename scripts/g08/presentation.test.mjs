import {test} from 'node:test';
import assert from 'node:assert/strict';
import {presentedPresses} from './presentation.mjs';

test('pair only frame-linked presses within process across ID reuse and packet reordering',()=>{
 const begin={name:'EventLatency',ts:1000,ph:'b',pid:1,id2:{local:'0x1'},
  args:{event_latency:{event_type:'MOUSE_PRESSED',surface_frame_trace_id:4,display_trace_id:5}}};
 const end={...begin,ph:'e',ts:3000,args:{}};
 assert.deepEqual(presentedPresses([
  end,{...end,pid:2,ts:1500},begin,{...begin,ts:4000,args:{event_latency:{event_type:'MOUSE_PRESSED'}}},
  {...end,ts:5500},{...begin,ts:6000},{...end,ts:9000}
 ]),{presses:3,values:[2,3]});
});
