import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readTiming} from './read-timing.mjs';

test('distinguish proxy queue and collector venue timings on one response',()=>{
  assert.deepEqual(readTiming('admission;dur=0.01, total;dur=414, nativeRead;desc=venue, venueQueue;dur=150, venuePace;dur=0.00, venueFetch;dur=260, venueDecode;dur=2, nativeQueue;dur=35.1, upstream;dur=450'),{
    admissionMs:0.01,totalMs:414,nativeRead:'venue',venueQueueMs:150,venuePaceMs:0,
    venueFetchMs:260,venueDecodeMs:2,nativeQueueMs:35.1,upstreamMs:450
  });
});

test('a shared read, hit and older collector do not fabricate venue times',()=>{
  assert.deepEqual(readTiming('nativeRead;desc=shared, nativeJoin;dur=23.45'),{nativeRead:'shared',nativeJoinMs:23.45});
  assert.deepEqual(readTiming('nativeRead;desc=cache'),{nativeRead:'cache'});
  assert.deepEqual(readTiming('chartAdmission;dur=200, nativeRead;desc=unknown'),{chartAdmissionMs:200});
});
