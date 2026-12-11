import {hostname} from 'node:os';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
const run=promisify(execFile);
const local=process.env.IQ_G02_PI_LOCAL==='1';if(local&&(process.arch!=='arm64'||hostname()!=='pi'))throw Error('Local Pi recorder requires verified arm64 pi host');
const execute=command=>local?run('bash',['-c',command],{timeout:15000,maxBuffer:16384}):run('tailscale',['ssh','daz@pi5',command],{timeout:15000,maxBuffer:16384});
/** Read only owned window metadata. Never inspect other window titles or tabs. */
export async function verifyPiForeground(requireForeground=true,targetWindow=null){
 const code=`import sys,json
t=json.load(sys.stdin);owned=[];focused=[];expected=${JSON.stringify(targetWindow)==='null'?'None':JSON.stringify(targetWindow)}
def visit(n,w=None):
 if n.get('type')=='workspace':w=n.get('num')
 if n.get('type')=='workspace' and n.get('num')==9:
  def has_focus(x):return x.get('focused',False) or any(has_focus(c) for c in x.get('nodes',[])+x.get('floating_nodes',[]))
  if has_focus(n):focused.append(9)
 if (n.get('window_properties')or{}).get('class')=='IQTerminalG02':owned.append({'workspace':w,'window':n.get('window'),'focused':n.get('focused'),'recorderTarget':n.get('name','').startswith('IQTerminal-G02-Recorder'),'rect':n.get('rect')})
 for c in n.get('nodes',[])+n.get('floating_nodes',[]):visit(c,w)
visit(t)
print(json.dumps({'workspace':9,'ownedWindows':owned,'foreground':bool(focused) and any(x['focused'] and (expected is None or x['window']==expected) for x in owned),'isolated':bool(owned) and all(x['workspace']==9 for x in owned)}))`;
 const quoted="'"+code.replaceAll("'","'\\''")+"'";
 const {stdout}=await execute('DISPLAY=:0 i3-msg -t get_tree | python3 -c '+quoted);
 const receipt=JSON.parse(stdout);if(!receipt.isolated||requireForeground&&!receipt.foreground)throw Error('Owned Pi browser is not foreground on authorized i3 workspace 9');return {...receipt,targetWindow};
}

export async function focusPiOwnedWindow(){
 const before=await verifyPiForeground(false),targets=before.ownedWindows.filter(w=>w.recorderTarget);if(targets.length!==1)throw Error('Exactly one owned recorder target window required');
 await execute(`DISPLAY=:0 i3-msg '[class="^IQTerminalG02$" title="^IQTerminal-G02-Recorder"] focus'`);return verifyPiForeground(true,targets[0].window);
}
