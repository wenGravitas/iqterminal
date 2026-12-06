import type {ExecutionComponent} from '../aggregation/execution-components';
import type {ExecutionHistoryEvent} from '../feed/execution-ranges';

export interface ExecutionHistoryControlState {
 selected:ExecutionComponent;index:number;count:number;pinned:boolean;page?:ExecutionHistoryEvent;
}
/** Native DOM navigation over already proved, contiguous cached ranges. */
export class ExecutionHistoryControls {
 readonly element=document.createElement('div');
 private message=document.createElement('span');
 private earlier=document.createElement('button');
 private later=document.createElement('button');
 private load=document.createElement('button');
 private retry=document.createElement('button');
 private signature='';private focusLatest:()=>void;
 constructor(actions:{earlier:()=>void;later:()=>void;load:()=>void;retry:()=>void;focusLatest:()=>void},signal:AbortSignal){
  this.focusLatest=actions.focusLatest;this.element.className='execution-history-controls';this.element.hidden=true;
  this.element.setAttribute('role','group');this.element.setAttribute('aria-label','Candle history');
  this.message.className='execution-history-message';this.message.setAttribute('role','status');
  this.message.setAttribute('aria-live','polite');
  const buttons=[
   [this.earlier,'Earlier','View earlier cached range',actions.earlier],
   [this.later,'Later','View later cached range',actions.later],
   [this.load,'Load earlier','Load earlier candles',actions.load],
   [this.retry,'Retry','Retry earlier candle history',actions.retry],
  ] as const;
  const actionsElement=document.createElement('div');actionsElement.className='execution-history-actions';
  for(const [button,text,label,run]of buttons){button.type='button';button.textContent=text;button.setAttribute('aria-label',label);button.title=label;button.addEventListener('click',run,{signal});actionsElement.append(button);}
  this.element.append(this.message,actionsElement);
 }
 update(state:ExecutionHistoryControlState|null){
  const visible=Boolean(state&&(state.count>1||state.pinned||state.selected.before!=='none'||state.selected.after!=='none'));
  if(!visible){const focused=this.element.contains(document.activeElement);if(!this.element.hidden)this.element.hidden=true;this.signature='';if(focused)this.focusLatest();return;}
  const {selected,index,count,pinned}=state!,page=selected.before==='none'?undefined:state!.page;
  const loading=page?.state==='loading',failed=page?.state==='unavailable',exhausted=page?.state==='exhausted';
  const boundary=selected.before!=='none'?selected.before:selected.after;
  const reason=failed?'Earlier history unavailable':loading?'Loading earlier candles…':exhausted?'No earlier retained candles':boundary==='pending'?'History gap pending':boundary==='unavailable'?'History gap unavailable':boundary==='not-loaded'?`${selected.before!=='none'?'Earlier':'Later'} candles not loaded`:pinned?'History pinned':'';
  const text=[count>1?`Range ${index+1}/${count}`:'',reason].filter(Boolean).join(' · ');
  const canLoad=selected.before!=='none'&&!exhausted&&!failed;
  const signature=JSON.stringify([text,index,count,canLoad,loading,failed]);if(signature===this.signature)return;this.signature=signature;
  this.element.hidden=false;this.message.textContent=text;this.message.title=text;
  this.earlier.hidden=index===0;this.later.hidden=index>=count-1;
  this.load.hidden=!canLoad;this.load.disabled=loading;this.retry.hidden=!failed;
 }
}
