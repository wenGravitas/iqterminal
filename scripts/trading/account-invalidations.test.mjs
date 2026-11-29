import {test} from 'node:test';
import assert from 'node:assert/strict';
import {AccountInvalidations} from './account-invalidations.mjs';
test('independent waiters cancel, coalesce and release bounded slots',async()=>{
 const hub=new AccountInvalidations({limit:2,deadlineMs:1000});
 const cursor=hub.cursor,a=new AbortController(),b=new AbortController();
 const first=hub.wait(cursor,a.signal),second=hub.wait(cursor,b.signal);const rejected=assert.rejects(first,/cancelled/);
 await assert.rejects(hub.wait(cursor),/capacity/);a.abort();await rejected;assert.equal(hub.pending,1);
 hub.invalidate();assert.equal((await second).changed,true);assert.equal(hub.pending,0);
 assert.equal((await hub.wait(cursor)).cursor,hub.cursor);hub.close();await assert.rejects(hub.wait(hub.cursor),/closed/);
});
test('deadline and concurrent shutdown drain every timer/listener/slot',async()=>{
 const hub=new AccountInvalidations({deadlineMs:5});const current=hub.cursor;
 assert.deepEqual(await hub.wait(current),{cursor:current,changed:false});assert.equal(hub.pending,0);
 const wait=hub.wait(current),rejected=assert.rejects(wait,/closed/);hub.close();hub.close();await rejected;assert.equal(hub.pending,0);
 hub.invalidate();assert.equal(hub.cursor,current);
});
