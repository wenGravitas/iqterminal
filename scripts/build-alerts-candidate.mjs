#!/usr/bin/env node
/** Isolated Alerts qualification bundle. Does not change the integrated release guard. */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { brotliCompressSync, gzipSync } from 'node:zlib';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..'),backend=resolve(root,'../iqterminal-server');
const git=(args,cwd=root)=>{const r=spawnSync('git',args,{cwd,encoding:'utf8'});if(r.status!==0)throw Error(r.stderr||'Git check failed');return r.stdout.trim();};
const run=(args,env=process.env)=>{const r=spawnSync('pnpm',args,{cwd:root,env,stdio:'inherit'});if(r.status!==0)throw Error('Candidate build failed');};
const sha=git(['rev-parse','HEAD']),backendSha=process.argv[process.argv.indexOf('--backend-sha')+1];
if(!process.argv.includes('--backend-sha')||!/^[a-f0-9]{40}$/.test(backendSha??''))throw Error('Usage: node scripts/build-alerts-candidate.mjs --backend-sha <pushed Alerts backend SHA>');
if(git(['branch','--show-current'])!=='dev')throw Error('Build this isolated candidate from the shared dev checkout');
for(const cwd of [root,backend])if(git(['status','--porcelain=v1','--untracked-files=all'],cwd))throw Error('Candidate source checkouts must be clean');
if(git(['ls-remote','origin','refs/heads/dev']).split(/\s/)[0]!==sha)throw Error('Push frontend dev before packaging the candidate');
if(git(['rev-parse','HEAD'],backend)!==backendSha||git(['ls-remote','github','refs/heads/feature/alerts-r1'],backend).split(/\s/)[0]!==backendSha)throw Error('Backend candidate must identify the pushed Alerts feature revision');
const releaseId=`${sha}-${backendSha}`,output=resolve(process.env.IQ_ALERTS_CANDIDATE_OUTPUT??join(homedir(),'.local/share/iqterminal-alerts-r1/releases')),destination=join(output,releaseId);
if(existsSync(destination))throw Error('Immutable candidate bundle already exists');mkdirSync(output,{recursive:true});const stage=mkdtempSync(join(output,'.incoming-'));
const walk=directory=>readdirSync(directory,{withFileTypes:true}).flatMap(entry=>entry.isDirectory()?walk(join(directory,entry.name)):[join(directory,entry.name)]);
const hash=content=>createHash('sha256').update(content).digest('hex');
try{
 run(['exec','tsc','--noEmit']);run(['exec','vite','build','--mode','staging','--outDir',join(stage,'dist')],{...process.env,VITE_DATA_MODE:'staging',VITE_HISTORY_TILES:'1',VITE_DIAGNOSTICS:'0',VITE_WALL_NEWEST_FIRST:'1',VITE_BUILD_COMMIT:sha});
 const files=[];for(const file of walk(join(stage,'dist'))){const content=readFileSync(file);files.push({path:file.slice(join(stage,'dist').length+1),bytes:content.length,sha256:hash(content)});if(/\.(html|js|mjs|css|json|svg|txt|xml|wasm)$/.test(file)){writeFileSync(file+'.br',brotliCompressSync(content));writeFileSync(file+'.gz',gzipSync(content));}}
 mkdirSync(join(stage,'runtime'));for(const file of ['staging-static-server.mjs','staging-proxy-routes.json'])cpSync(join(root,'scripts',file),join(stage,'runtime',file));
 const manifest={schemaVersion:1,releaseId,candidate:'alerts-r1',frontend:{repository:'wenGravitas/iqterminal',commit:sha},backend:{repository:'wenGravitas/iqterminal-server',commit:backendSha},build:{viteMode:'staging',viteProduction:true,node:process.version,arch:process.arch},configuration:{diagnostics:false,dataMode:'staging',historyTiles:true},assets:{sha256:files}};
 writeFileSync(join(stage,'release.json'),JSON.stringify(manifest,null,2)+'\n');
 writeFileSync(join(stage,'Dockerfile'),'ARG BASE_IMAGE\nFROM ${BASE_IMAGE}\nCOPY --chown=1000:1000 runtime /opt/iqterminal-alerts-web\nUSER 1000:1000\nENTRYPOINT ["node","/opt/iqterminal-alerts-web/staging-static-server.mjs"]\nCMD []\n');
 writeFileSync(join(stage,'bundle.sha256'),walk(stage).sort().map(file=>`${hash(readFileSync(file))}  ${file.slice(stage.length+1)}`).join('\n')+'\n');renameSync(stage,destination);console.log(JSON.stringify({releaseId,releaseDir:destination,frontendSha:sha,backendSha,candidate:true}));
}catch(error){rmSync(stage,{recursive:true,force:true});throw error;}
