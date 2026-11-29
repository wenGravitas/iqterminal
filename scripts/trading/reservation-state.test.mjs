import {test} from 'node:test';
import assert from 'node:assert/strict';
import {hasEntryReservation,hasExclusiveReservation} from './reservation-state.mjs';
test('exclusive unknown-loss ownership is never inferred absent from null monetary risk',()=>{
 const root={reservationKind:'unprotected-exclusive',risk:null,reservationRootId:null,status:'unknown'};
 for(const status of ['unknown','acknowledged']){assert.equal(hasEntryReservation({...root,status}),true);assert.equal(hasExclusiveReservation({...root,status}),true);}
 for(const patch of [{status:'rejected'},{reconciledFlat:true},{reservationRootId:'parent'}])assert.equal(hasEntryReservation({...root,...patch}),false);
 assert.equal(hasEntryReservation({risk:'1',reservationRootId:null,status:'unknown'}),true);
 assert.equal(hasExclusiveReservation({risk:'1',reservationRootId:null,status:'unknown'}),false);
 assert.equal(hasEntryReservation({risk:null,reservationRootId:null,status:'unknown'}),false);
});
