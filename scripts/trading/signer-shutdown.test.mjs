import {spawn} from 'node:child_process';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {drainSignerChild} from './signer-shutdown.mjs';
test('EOF permits graceful stream/SDK cleanup before owner observes exit',async()=>{
 const calls=[];let exit;const closed=new Promise(resolve=>exit=resolve);
 const child={stdin:{end(){calls.push('eof');}},kill(signal){calls.push(signal);}};
 let done=false;const closing=drainSignerChild(child,closed,1000).then(()=>done=true);await Promise.resolve();assert.equal(done,false);calls.push('stream-drained','sdk-closed');exit();await closing;assert.deepEqual(calls,['eof','stream-drained','sdk-closed']);
});
test('termination request alone does not count as drained; hard kill still awaits exit',async()=>{
 const calls=[];let exit;const closed=new Promise(resolve=>exit=resolve);
 const child={stdin:{end(){calls.push('eof');}},kill(signal){calls.push(signal);if(signal==='SIGKILL')exit();}};
 await drainSignerChild(child,closed,2,2);assert.deepEqual(calls,['eof','SIGTERM','SIGKILL']);
});

test('real child receives EOF and exits after its asynchronous cleanup without a signal',async()=>{
 const child=spawn(process.execPath,['-e',`process.stdin.resume();process.stdin.on('end',()=>setTimeout(()=>{process.stdout.write('cleanup-complete');process.exit(0)},10));`],{stdio:['pipe','pipe','pipe']});
 let output='';child.stdout.on('data',bytes=>output+=bytes);
 const closed=new Promise((resolve,reject)=>{child.once('error',reject);child.once('close',(code,signal)=>{try{assert.equal(code,0);assert.equal(signal,null);resolve();}catch(error){reject(error);}});});
 await drainSignerChild(child,closed);assert.equal(output,'cleanup-complete');assert.notEqual(child.exitCode,null);
});
