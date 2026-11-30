#!/usr/bin/env node
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {readFile,mkdir,lstat,writeFile,rename,open,unlink,mkdtemp,rm} from 'node:fs/promises';
import {homedir,tmpdir} from 'node:os';
import {join,resolve,isAbsolute} from 'node:path';
import {fileURLToPath} from 'node:url';
import {randomBytes} from 'node:crypto';
const execute=promisify(execFile);
function pathValue(value){if(typeof value!=='string'||!isAbsolute(value)||value.length>2048||/[\x00-\x1f\x7f]/.test(value))throw Error('Use trusted absolute installation paths');return value;}
function literalPath(value){return pathValue(value).replaceAll('%','%%');}
function quote(value,command=false){let text=literalPath(value).replaceAll('\\','\\\\').replaceAll('"','\\"');if(command)text=text.replaceAll('$',()=> '$$');return '"'+text+'"';}
function environment(name,value){return '"'+name+'='+quote(value).slice(1,-1)+'"';}
export function localAccountUnit({repository,node,python,home=homedir()}){for(const value of [repository,node,python,home])pathValue(value);return`[Unit]
Description=IQ Terminal local application and encrypted account component
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
EnvironmentFile=%h/.config/iqterminal/local-terminal.env
Environment=${environment('IQ_LIGHTER_PYTHON',python)}
WorkingDirectory=${literalPath(repository)}
ExecStart=${quote(node,true)} --experimental-strip-types --experimental-transform-types ${quote(join(repository,'scripts/local-terminal.mjs'),true)}
UMask=0077
NoNewPrivileges=true
PrivateTmp=true
ProtectSystem=strict
ProtectHome=read-only
ReadWritePaths=${quote(join(home,'.local/state/iqterminal'))}
TimeoutStopSec=120
Restart=no

[Install]
WantedBy=default.target
`;}
async function writePrivate(path,bytes){const temp=path+'.install-'+randomBytes(8).toString('hex');let file;try{file=await open(temp,'wx',0o600);await file.writeFile(bytes);await file.sync();await file.close();file=undefined;await rename(temp,path);}finally{await file?.close();await unlink(temp).catch(e=>{if(e.code!=='ENOENT')throw e;});}}
/** One-time trusted installer. It never opens a vault or reads account secrets.
 * Existing artifact environment, credentials, ledgers and ownership files stay intact. */
export async function installLocalAccounts({repository,node=process.execPath,python=join(homedir(),'.local/share/iq-trading-lighter-venv/bin/python'),home=homedir(),apply=false,start=false,enable=false}){
 repository=pathValue(resolve(repository));node=pathValue(node);python=pathValue(python);home=pathValue(home);
 if(home!==homedir())throw Error('Install only for the current user');
 const version=await execute(node,['--version'],{timeout:5000,maxBuffer:1024});if(version.stdout.trim()!=='v22.22.0')throw Error('Use qualified Node 22.22.0');
 await execute(python,[join(repository,'scripts/trading/lighter-signing-worker.py'),'--check-install'],{timeout:30000,maxBuffer:4096});
 const envPath=join(home,'.config/iqterminal/local-terminal.env'),envStat=await lstat(envPath);if(!envStat.isFile()||envStat.isSymbolicLink()||envStat.uid!==process.getuid()||(envStat.mode&0o077))throw Error('Existing private local production artifact configuration is required');
 const unit=localAccountUnit({repository,node,python,home}),path=join(home,'.config/systemd/user/iq-local-terminal.service');
 const verification=await mkdtemp(join(tmpdir(),'iq-local-unit-verify-'));try{const candidate=join(verification,'iq-local-terminal.service');await writeFile(candidate,unit,{mode:0o600});await execute('systemd-analyze',['--user','verify',candidate],{timeout:15000,maxBuffer:4096});}finally{await rm(verification,{recursive:true,force:true});}
 if(!apply)return{verified:true,changed:false,applied:false};
 await mkdir(join(home,'.local/state/iqterminal'),{recursive:true,mode:0o700});await mkdir(join(home,'.config/systemd/user'),{recursive:true,mode:0o700});
 let previous;try{const stat=await lstat(path);if(!stat.isFile()||stat.isSymbolicLink()||stat.uid!==process.getuid())throw Error('Existing unit requires ownership review');previous=await readFile(path,'utf8');}catch(e){if(e.code!=='ENOENT')throw e;}
 const changed=previous!==unit;if(changed){if(previous!==undefined){const backup=path+'.before-local-accounts';try{await writeFile(backup,previous,{flag:'wx',mode:0o600});}catch(e){if(e.code!=='EEXIST')throw e;}}await writePrivate(path,unit);}
 const managerEnv={...process.env,XDG_RUNTIME_DIR:join('/run/user',String(process.getuid())),DBUS_SESSION_BUS_ADDRESS:`unix:path=/run/user/${process.getuid()}/bus`};
 await execute('systemctl',['--user','daemon-reload'],{env:managerEnv,timeout:15000,maxBuffer:4096});if(enable)await execute('systemctl',['--user','enable','iq-local-terminal.service'],{env:managerEnv,timeout:15000,maxBuffer:4096});if(start)await execute('systemctl',['--user',changed?'restart':'start','iq-local-terminal.service'],{env:managerEnv,timeout:130000,maxBuffer:4096});return{verified:true,changed,applied:true};
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){const args=process.argv.slice(2);if(args.some(a=>!['--apply','--start','--enable'].includes(a)))throw Error('Supported options: --apply --start --enable');const result=await installLocalAccounts({repository:fileURLToPath(new URL('../../',import.meta.url)),apply:args.includes('--apply'),start:args.includes('--start'),enable:args.includes('--enable')});process.stdout.write(JSON.stringify(result)+'\n');}
