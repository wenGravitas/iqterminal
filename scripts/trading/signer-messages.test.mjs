import {test} from 'node:test';
import assert from 'node:assert/strict';
import {routeSignerMessage} from './signer-messages.mjs';
test('account invalidations cannot satisfy a pending signer response or expose extra fields',()=>{
 const identity={accountIndex:1,apiKeyIndex:2},events=[],responses=[];
 const route=value=>routeSignerMessage(JSON.stringify(value),identity,event=>events.push(event),response=>responses.push(response));
 const event={event:'account-invalidation',...identity,reason:'changed'};
 route(event);assert.deepEqual(events,[{reason:'changed'}]);assert.equal(responses.length,0);
 route({code:200,status:'acknowledged'});assert.equal(responses.length,1);
 for(const patch of [{accountIndex:3},{apiKeyIndex:4},{event:'result'},{reason:'filled'},{token:'must-not-leave-child'},{code:200}])assert.throws(()=>route({...event,...patch}));
 assert.throws(()=>routeSignerMessage('x'.repeat(2*1024*1024+1),identity,()=>{},()=>{}));
 assert.equal(events.length,1);assert.equal(responses.length,1);
});
