#!/usr/bin/env node
import {readFile} from 'node:fs/promises';
import {join,isAbsolute} from 'node:path';
import {homedir} from 'node:os';
import {promisify} from 'node:util';
import {execFile} from 'node:child_process';
import {createStagingStaticServer,stagingUpstreams} from './staging-static-server.mjs';
import {createLocalAccountRuntime} from './trading/local-account-runtime.mjs';
if(process.versions.node!=='22.22.0')throw Error('Installed local IQ requires its qualified Node 22.22.0 runtime');
const python=process.env.IQ_LIGHTER_PYTHON??join(homedir(),'.local/share/iq-trading-lighter-venv/bin/python');
if(!isAbsolute(python))throw Error('Installed signer runtime must use an absolute path');
// Locked installation/native check is read-only. It never starts a signing account.
await promisify(execFile)(python,[new URL('./trading/lighter-signing-worker.py',import.meta.url).pathname,'--check-install'],{timeout:30000,maxBuffer:4096});
const runtime=await createLocalAccountRuntime({directory:join(homedir(),'.local/state/iqterminal/local-accounts'),python});
let server;try{server=createStagingStaticServer({staticRoot:process.env.IQ_STATIC_ROOT,releaseFile:process.env.IQ_RELEASE_FILE,routes:JSON.parse(await readFile(new URL('./staging-proxy-routes.json',import.meta.url),'utf8')),upstreams:stagingUpstreams('pi'),bindHost:'127.0.0.1',port:4173,localAccountHandler:runtime.handle});}catch(error){await runtime.close();throw error;}
server.on('listening',()=>process.stdout.write('IQ local application ready on http://127.0.0.1:4173; mainnet execution is locked.\n'));
let closing;const close=()=>closing??=(async()=>{await runtime.close();await new Promise(resolve=>server.close(resolve));})();
for(const signal of ['SIGINT','SIGTERM'])process.once(signal,()=>{void close().then(()=>process.exit(0),()=>{process.stderr.write('IQ shutdown requires ownership review. Private state has been retained.\n');process.exitCode=1;});});
