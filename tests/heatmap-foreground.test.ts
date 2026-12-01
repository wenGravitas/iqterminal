import{test,expect,vi,beforeEach,afterEach}from'vitest';
const state=vi.hoisted(()=>({focus:'IQ Heatmap R1 acceptance',pid:4242,foreign:false,windowId:3}));
vi.mock('node:fs',()=>({readFileSync:()=>JSON.stringify({pid:process.pid,prior:'3',original:[1]}),mkdirSync:vi.fn(),writeFileSync:vi.fn(),unlinkSync:vi.fn(),rmdirSync:vi.fn()}));
vi.mock('node:child_process',()=>({execFileSync:vi.fn((program:string,args:string[])=>{
 if(program==='xprop')return `_NET_WM_PID(CARDINAL) = ${state.pid}`;
 if(args[1]==='get_workspaces')return JSON.stringify([{name:state.focus,focused:true}]);
 if(args[1]==='get_tree')return JSON.stringify({nodes:[{type:'workspace',name:'3',nodes:[{id:1,window:101,window_properties:{class:'Xfce4-terminal'}}]},{type:'workspace',name:'IQ Heatmap R1 acceptance',nodes:[{id:state.windowId,window:103,window_properties:{class:'IQHeatmapR1Perf'}},...(state.foreign?[{id:4,window:104,window_properties:{class:'Other'}}]:[])]}]});
 return '[{"success":true}]';
})}));
import{execFileSync}from'node:child_process';
import setup,{placeOwnedForegroundWindow,verifyForegroundWindow}from'../scripts/heatmap-foreground';
beforeEach(()=>{vi.stubEnv('IQ_HEATMAP_FOREGROUND','idle-pi-authorized');vi.stubEnv('DISPLAY',':0');Object.assign(state,{focus:'IQ Heatmap R1 acceptance',pid:4242,foreign:false,windowId:3});vi.clearAllMocks();});
afterEach(()=>vi.unstubAllEnvs());
test('ordinary launches cannot activate the foreground exception',()=>{vi.stubEnv('IQ_HEATMAP_FOREGROUND','');expect(()=>setup()).toThrow(/explicit idle-Pi/);expect(execFileSync).not.toHaveBeenCalled();});
test('moving a browser requires independent CDP and X11 PID agreement',()=>{expect(()=>placeOwnedForegroundWindow(123)).toThrow(/PID does not match/);expect(vi.mocked(execFileSync).mock.calls.filter(c=>c[0]==='i3-msg'&&c[1]?.length===1)).toHaveLength(0);});
test('only the newly owned window is moved and focused',()=>{expect(placeOwnedForegroundWindow(4242).windowId).toBe(3);const commands=vi.mocked(execFileSync).mock.calls.filter(c=>c[0]==='i3-msg'&&c[1]?.length===1).map(c=>c[1]![0]);expect(commands).toEqual(['[con_id="3"] move container to workspace "IQ Heatmap R1 acceptance"','[con_id="3"] focus']);});
test('focus loss, foreign windows and replaced browser windows invalidate measurements',()=>{expect(verifyForegroundWindow(3).windowId).toBe(3);state.focus='3';expect(()=>verifyForegroundWindow(3)).toThrow(/lost focus/);state.focus='IQ Heatmap R1 acceptance';state.foreign=true;expect(()=>verifyForegroundWindow(3)).toThrow(/Unrelated window/);state.foreign=false;state.windowId=5;expect(()=>verifyForegroundWindow(3)).toThrow(/window changed/);});
