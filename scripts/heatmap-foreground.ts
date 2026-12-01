import{execFileSync}from'node:child_process';
import{mkdirSync,writeFileSync,readFileSync,unlinkSync,rmdirSync}from'node:fs';
const root='/tmp/iq-heatmap-foreground.lock';
export const foregroundClass='IQHeatmapR1Perf',foregroundWorkspace='IQ Heatmap R1 acceptance';
export const foregroundSelected=()=>process.env.IQ_HEATMAP_FOREGROUND==='idle-pi-authorized';
function ipc(type:string){return JSON.parse(execFileSync('i3-msg',['-t',type],{encoding:'utf8',timeout:3000}));}
function command(value:string){const result=JSON.parse(execFileSync('i3-msg',[value],{encoding:'utf8',timeout:3000}));if(result.some((r:any)=>!r.success))throw Error('Foreground workspace command failed');}
function windows(node:any,workspace=''):Array<{id:number;window:number;workspace:string;class:string}>{
 const name=node.type==='workspace'?node.name:workspace;
 return[...(node.window?[{id:node.id,window:node.window,workspace:name,class:String(node.window_properties?.class??'')}]:[]),...(node.nodes??[]).flatMap((n:any)=>windows(n,name)),...(node.floating_nodes??[]).flatMap((n:any)=>windows(n,name))];
}
interface Lease {pid:number;prior:string;original:number[]}
function lease():Lease{const value=JSON.parse(readFileSync(root+'/owner.json','utf8'));if(!Number.isSafeInteger(value.pid)||typeof value.prior!=='string'||!Array.isArray(value.original))throw Error('Invalid foreground test ownership');process.kill(value.pid,0);return value;}
export function placeOwnedForegroundWindow(browserPid:number){
 if(!foregroundSelected()||!Number.isSafeInteger(browserPid)||browserPid<1)throw Error('Explicit owned foreground browser required');
 const owner=lease(),test=windows(ipc('get_tree')).filter(w=>w.class.toLowerCase()===foregroundClass.toLowerCase());
 if(test.length!==1||owner.original.includes(test[0].id))throw Error('Owned foreground browser not yet identified');
 const pid=execFileSync('xprop',['-id',String(test[0].window),'_NET_WM_PID'],{encoding:'utf8',timeout:3000}).match(/=\s*(\d+)/)?.[1];
 if(Number(pid)!==browserPid)throw Error('Foreground window PID does not match the Playwright browser');
 // Incumbent i3 rules route Playwright profiles to workspace 9. Move only the
 // newly created, CDP/X11 PID-verified browser; never edit those rules.
 command(`[con_id="${test[0].id}"] move container to workspace ${JSON.stringify(foregroundWorkspace)}`);
 command(`[con_id="${test[0].id}"] focus`);
 return verifyForegroundWindow();
}
export function verifyForegroundWindow(expectedId?:number){
 if(!foregroundSelected())throw Error('Explicit foreground authorization selection required');
 const owner=lease(),all=windows(ipc('get_tree')),test=all.filter(w=>w.class.toLowerCase()===foregroundClass.toLowerCase());
 if(ipc('get_workspaces').find((w:any)=>w.focused)?.name!==foregroundWorkspace)throw Error('Foreground test workspace lost focus; measurement invalid');
 if(test.length!==1||test[0].workspace!==foregroundWorkspace)throw Error('Expected exactly one owned test browser in the foreground workspace: '+JSON.stringify(all));
 if(expectedId!==undefined&&test[0].id!==expectedId)throw Error('Owned foreground browser window changed');
 if(all.some(w=>w.workspace===foregroundWorkspace&&!test.includes(w)))throw Error('Unrelated window entered the test workspace');
 if(all.some(w=>!owner.original.includes(w.id)&&!test.includes(w)))throw Error('Unexpected desktop window appeared during foreground testing');
 return{workspace:foregroundWorkspace,windowId:test[0].id,class:test[0].class};
}
/** User-authorized idle-Pi acceptance only. Ordinary browser guards remain
 * unchanged. No i3 rules, user profiles or existing windows are modified. */
export default function setupForeground(){
 if(!foregroundSelected()||process.env.DISPLAY!==':0')throw Error('Foreground acceptance requires explicit idle-Pi selection and DISPLAY=:0');
 const all=windows(ipc('get_tree')),workspaces=ipc('get_workspaces');
 if(all.some(w=>!['Xfce4-terminal','i3bar'].includes(w.class)))throw Error('Desktop is not idle: preserve existing windows and refuse foreground launch');
 if(workspaces.some((w:any)=>w.name===foregroundWorkspace))throw Error('Reserved foreground workspace already exists');
 const prior=workspaces.find((w:any)=>w.focused)?.name;if(typeof prior!=='string')throw Error('No focused workspace to restore');
 mkdirSync(root,{mode:0o700});
 const owner:Lease={pid:process.pid,prior,original:all.map(w=>w.id)};
 writeFileSync(root+'/owner.json',JSON.stringify(owner),{mode:0o600,flag:'wx'});
 const cleanup=()=>{
  const current=lease();if(current.pid!==process.pid)throw Error('Foreground owner changed; refusing cleanup');
  if(windows(ipc('get_tree')).some(w=>w.class.toLowerCase()===foregroundClass.toLowerCase()))throw Error('Owned test browser still exists; preserve lease for investigation');
  if(ipc('get_workspaces').find((w:any)=>w.focused)?.name===foregroundWorkspace)command('workspace '+JSON.stringify(prior));
  unlinkSync(root+'/owner.json');rmdirSync(root);
 };
 try{command('workspace '+JSON.stringify(foregroundWorkspace));if(windows(ipc('get_tree')).some(w=>w.workspace===foregroundWorkspace))throw Error('Reserved workspace is not empty');}
 catch(error){cleanup();throw error;}
 return cleanup;
}
