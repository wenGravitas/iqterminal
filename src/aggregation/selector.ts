import './selector.css';
import Decimal from 'decimal.js';
import {aggregationKey,aggregationLabel,aggregationSpec,type AggregationSpec,type TimeUnit} from './spec';
import {IntervalPresetRepository,INTERVAL_PREFERENCES_EVENT,INTERVAL_PREFERENCES_KEY,type IntervalPreset} from './presets';
export interface IntervalSelectorContext {selected:AggregationSpec;instrument:string;instrumentLabel:string;tickSize:string}
export interface IntervalSelectorOptions {
 context:()=>IntervalSelectorContext;
 select:(spec:AggregationSpec)=>void|Promise<void>;
 /** null means available; a reason keeps the item discoverable but disabled. */
 unavailable:(spec:AggregationSpec)=>string|null;
 repository?:IntervalPresetRepository;
}
function button(text:string,label:string,action:()=>void){const b=document.createElement('button');b.type='button';b.textContent=text;b.setAttribute('aria-label',label);b.addEventListener('click',action);return b;}
function label(text:string,control:HTMLElement){const l=document.createElement('label');const title=document.createElement('span');title.textContent=text;l.append(title,control);return l;}
/** Compact Operate surface: existing terminal tokens, native focus and controls. */
export class IntervalSelector {
 readonly element=document.createElement('div');readonly trigger:HTMLButtonElement;
 readonly dialog=document.createElement('dialog');
 private favourites=document.createElement('div');private content=document.createElement('div');private status=document.createElement('p');
 private scope=document.createElement('select');private repository:IntervalPresetRepository;private abort=new AbortController();private pending=false;
 private resize?:ResizeObserver;private syncKey='';private editing:string|null=null;private mode:'choose'|'manage'|'edit'='choose';private renderedMode='';private repositoryError='';
 constructor(private options:IntervalSelectorOptions){
  this.repository=options.repository??new IntervalPresetRepository(localStorage,()=>crypto.randomUUID(),()=>window.dispatchEvent(new Event(INTERVAL_PREFERENCES_EVENT)));
  this.element.className='interval-selector';this.favourites.className='interval-favourites';this.favourites.setAttribute('role','group');this.favourites.setAttribute('aria-label','Favourite intervals');
  this.trigger=button('','Choose interval',()=>this.open());this.trigger.className='interval-trigger';this.trigger.setAttribute('aria-haspopup','dialog');this.trigger.setAttribute('aria-expanded','false');
  this.element.append(this.favourites,this.trigger);this.dialog.className='interval-dialog';this.dialog.setAttribute('aria-label','Candle interval');
  const header=document.createElement('header'),title=document.createElement('strong');title.textContent='Candle interval';header.append(title,button('×','Close interval selector',()=>this.close()));
  this.scope.setAttribute('aria-label','Preset scope');this.scope.add(new Option('Global presets','global'));this.scope.add(new Option('This instrument','instrument'));
  this.scope.addEventListener('change',()=>{this.mode='choose';this.render();},{signal:this.abort.signal});
  const scopes=document.createElement('div');scopes.className='interval-scope';scopes.append(this.scope);
  this.content.className='interval-content';this.status.className='interval-status';this.status.setAttribute('role','status');
  this.dialog.append(header,scopes,this.content,this.status);document.body.append(this.dialog);
  for(const type of ['pointerdown','mousedown','keydown'])this.dialog.addEventListener(type,e=>e.stopPropagation(),{signal:this.abort.signal});
  this.dialog.addEventListener('close',()=>{this.trigger.setAttribute('aria-expanded','false');this.trigger.focus();},{signal:this.abort.signal});
  this.dialog.addEventListener('click',event=>{if(event.target===this.dialog){const r=this.dialog.getBoundingClientRect();if(event.clientX<r.left||event.clientX>r.right||event.clientY<r.top||event.clientY>r.bottom)this.close();}},{signal:this.abort.signal});
  this.dialog.addEventListener('keydown',event=>this.navigate(event),{signal:this.abort.signal});
  const refresh=()=>{try{this.repository.reload();this.repositoryError='';this.sync();if(this.dialog.open)this.render();}catch(error){this.message(error);}};
  window.addEventListener(INTERVAL_PREFERENCES_EVENT,refresh,{signal:this.abort.signal});
  window.addEventListener('storage',event=>{if(event.key===INTERVAL_PREFERENCES_KEY)refresh();},{signal:this.abort.signal});
  window.addEventListener('resize',()=>{if(this.dialog.open)this.position();},{signal:this.abort.signal});
  this.sync();
  queueMicrotask(()=>{
   if(this.abort.signal.aborted)return;
   const host=this.element.closest('.chart-toolbar-wrap')??this.element.parentElement;if(!host)return;
   this.resize=new ResizeObserver(entries=>{for(const entry of entries)this.element.dataset.narrow=String(entry.contentRect.width<480);});this.resize.observe(host);
  });
 }
 private instrument(){return this.scope.value==='instrument'?this.options.context().instrument:undefined;}
 private message(error:unknown){this.repositoryError=error instanceof Error?error.message:String(error);this.status.textContent=this.repositoryError;}
 private mutate(action:()=>void){
  const active=document.activeElement as HTMLElement|null,focusId=active?.dataset.focusId,aria=active?.getAttribute('aria-label');
  try{action();this.repositoryError='';this.sync();this.render();
   const target=focusId?this.content.querySelector<HTMLElement>(`[data-focus-id="${CSS.escape(focusId)}"]`):aria?this.content.querySelector<HTMLElement>(`[aria-label="${CSS.escape(aria)}"]`):null;
   (target??this.content.querySelector<HTMLButtonElement>('button:not(:disabled)'))?.focus({preventScroll:true});
  }catch(error){this.message(error);}
 }
 private title(spec:AggregationSpec){
  if(spec.kind==='time')return aggregationLabel(spec);
  if(spec.distanceUnit==='price')return `${aggregationLabel(spec)} · quote-price distances`;
  const tick=this.options.context().tickSize;
  try{return `${aggregationLabel(spec)} · ticks · continuation ${new Decimal(spec.continuation).mul(tick).toString()}, reversal ${new Decimal(spec.reversal).mul(tick).toString()} in quote price (tick ${tick})`;}catch{return `${aggregationLabel(spec)} · ticks · native tick size unavailable`;}
 }
 refreshAvailability(){this.sync();if(this.dialog.open&&this.mode!=='edit'){const label=(document.activeElement as HTMLElement|null)?.getAttribute('aria-label');this.render();if(label)Array.from(this.dialog.querySelectorAll<HTMLButtonElement>('button')).find(button=>button.getAttribute('aria-label')===label&&!button.disabled)?.focus();}}
 sync(){
  const context=this.options.context(),set=this.repository.effective(context.instrument);
  const key=JSON.stringify([context.instrument,context.tickSize,aggregationKey(context.selected),aggregationLabel(context.selected),this.pending,set.favourites.map(id=>{const p=set.presets.find(p=>p.id===id);return p?[p.id,p.name,aggregationKey(p.spec),this.options.unavailable(p.spec)]:id;})]);
  if(key===this.syncKey)return;this.syncKey=key;
  this.trigger.textContent=`${aggregationLabel(context.selected)} ▾`;this.trigger.title=this.title(context.selected);
  this.favourites.replaceChildren();
  for(const id of set.favourites){const p=set.presets.find(p=>p.id===id);if(!p)continue;const b=this.selectionButton(p);b.className='interval-favourite';this.favourites.append(b);}
 }
 private selectionButton(p:IntervalPreset){
  const b=button(aggregationLabel(p.spec),`Select ${aggregationLabel(p.spec)}`,()=>void this.choose(p));
  const unavailable=this.options.unavailable(p.spec);b.disabled=!!unavailable||this.pending;b.title=[p.name,this.title(p.spec),unavailable].filter(Boolean).join(' · ');
  b.setAttribute('aria-pressed',String(aggregationKey(p.spec)===aggregationKey(this.options.context().selected)));return b;
 }
 private async choose(p:IntervalPreset){
  if(this.pending)return;const unavailable=this.options.unavailable(p.spec);if(unavailable){this.message(unavailable);return;}
  this.pending=true;this.render();
  try{await this.options.select(structuredClone(p.spec));this.close();this.sync();}catch(error){this.message(error);}finally{this.pending=false;this.sync();if(this.dialog.open)this.render();}
 }
 open(){this.mode='choose';this.repositoryError='';this.render();if(!this.dialog.open)this.dialog.showModal();this.trigger.setAttribute('aria-expanded','true');this.position();this.content.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus();}
 close(){this.dialog.close();}
 private position(){const r=this.trigger.getBoundingClientRect(),width=Math.min(390,window.innerWidth-24);this.dialog.style.width=`${width}px`;this.dialog.style.left=`${Math.max(12,Math.min(r.left,window.innerWidth-width-12))}px`;this.dialog.style.top=`${Math.max(12,Math.min(r.bottom+4,window.innerHeight-Math.min(620,window.innerHeight-24)-12))}px`;}
 private render(){
  const scroll=this.renderedMode===this.mode?this.content.scrollTop:0;this.renderedMode=this.mode;
  this.status.textContent=this.repositoryError;this.content.replaceChildren();
  if(this.mode==='edit'){this.renderEditor();return;}
  const set=this.repository.effective(this.instrument()),tools=document.createElement('div');tools.className='interval-actions';
  tools.append(button('Add interval','Add custom interval',()=>{this.editing=null;this.mode='edit';this.render();}),button(this.mode==='manage'?'Done':'Manage','Manage interval presets',()=>{this.mode=this.mode==='manage'?'choose':'manage';this.render();}));
  if(this.instrument()&&Object.hasOwn(this.repository.snapshot().instruments,this.instrument()!))tools.append(button('Use global','Use global interval presets',()=>this.mutate(()=>this.repository.resetInstrument(this.instrument()!))));
  this.content.append(tools);
  const groups:[string,(p:IntervalPreset)=>boolean][]=[['Seconds',p=>p.spec.kind==='time'&&p.spec.unit==='second'],['Minutes',p=>p.spec.kind==='time'&&p.spec.unit==='minute'],['Hours',p=>p.spec.kind==='time'&&p.spec.unit==='hour'],['Calendar',p=>p.spec.kind==='time'&&['day','week','month'].includes(p.spec.unit)],['Trend reversal',p=>p.spec.kind==='trend-reversal']];
  for(const [name,matches] of groups){const entries=set.presets.filter(matches);if(!entries.length)continue;const section=document.createElement('section'),heading=document.createElement('h3');heading.textContent=name;section.append(heading);
   const list=document.createElement('div');list.className=this.mode==='manage'?'interval-manage-list':'interval-preset-list';
   for(const p of entries){const row=document.createElement('div');row.className='interval-preset';row.append(this.selectionButton(p));
    const favourite=set.favourites.includes(p.id),star=button(favourite?'★':'☆',`${favourite?'Remove':'Add'} ${aggregationLabel(p.spec)} ${favourite?'from':'to'} favourites`,()=>this.mutate(()=>this.repository.favourite(p.id,!favourite,this.instrument())));star.dataset.focusId=`favourite:${p.id}`;star.setAttribute('aria-pressed',String(favourite));row.append(star);
    if(this.mode==='manage'){
     row.append(button('Edit',`Edit ${p.name}`,()=>{this.editing=p.id;this.mode='edit';this.render();}),button('Copy',`Duplicate ${p.name}`,()=>this.mutate(()=>{this.repository.duplicate(p.id,this.instrument());})),button('×',`Delete ${p.name}`,()=>this.mutate(()=>this.repository.remove(p.id,this.instrument()))));
     const index=entries.findIndex(item=>item.id===p.id),previous=entries[index-1],next=entries[index+1];
     const up=button('↑',`Move ${p.name} up`,()=>this.mutate(()=>this.repository.move(p.id,set.presets.findIndex(item=>item.id===previous?.id),this.instrument()))),down=button('↓',`Move ${p.name} down`,()=>this.mutate(()=>this.repository.move(p.id,set.presets.findIndex(item=>item.id===next?.id),this.instrument())));up.disabled=index===0;down.disabled=index===entries.length-1;row.append(up,down);
    }list.append(row);
   }section.append(list);this.content.append(section);
  }
  this.content.scrollTop=scroll;
 }
 private renderEditor(){
  const saved=this.repository.effective(this.instrument()).presets.find(p=>p.id===this.editing),spec=saved?.spec;
  const form=document.createElement('form');form.className='interval-editor';
  const kind=document.createElement('select');kind.setAttribute('aria-label','Aggregation');kind.add(new Option('Time','time'));kind.add(new Option('Trend reversal','trend-reversal'));kind.value=spec?.kind??'time';
  const name=document.createElement('input');name.setAttribute('aria-label','Preset name');name.maxLength=40;name.value=saved?.name??'';name.placeholder='Optional name';
  const fields=document.createElement('div');fields.className='interval-editor-fields';
  const period=document.createElement('input');period.type='number';period.min='1';period.step='1';period.max='1000000';period.value=spec?.kind==='time'?String(spec.period):'1';period.setAttribute('aria-label','Period');
  const unit=document.createElement('select');unit.setAttribute('aria-label','Time unit');for(const value of ['second','minute','hour','day','week','month'])unit.add(new Option(`${value}s`,value));unit.value=spec?.kind==='time'?spec.unit:'minute';
  const continuation=document.createElement('input'),reversal=document.createElement('input');for(const [input,title,value] of [[continuation,'Continuation',spec?.kind==='trend-reversal'?spec.continuation:'50'],[reversal,'Reversal',spec?.kind==='trend-reversal'?spec.reversal:'29']] as const){input.type='text';input.inputMode='decimal';input.maxLength=32;input.value=value;input.setAttribute('aria-label',title);}
  const distance=document.createElement('select');distance.setAttribute('aria-label','Distance unit');distance.add(new Option('Native ticks','ticks'));distance.add(new Option('Quote price','price'));distance.value=spec?.kind==='trend-reversal'?spec.distanceUnit:'ticks';
  const effective=document.createElement('p');effective.className='interval-effective';
  const current=()=>aggregationSpec(kind.value==='time'?{version:1,kind:'time',period:Number(period.value),unit:unit.value as TimeUnit}:{version:1,kind:'trend-reversal',continuation:continuation.value,reversal:reversal.value,distanceUnit:distance.value});
  const preview=()=>{try{effective.textContent=kind.value==='trend-reversal'?this.title(current()):'';}catch{effective.textContent='Enter positive distances; ticks use whole numbers.';}};
  const drawFields=()=>{fields.replaceChildren(...(kind.value==='time'?[label('Period',period),label('Unit',unit)]:[label('Continuation',continuation),label('Reversal',reversal),label('Distance',distance)]));preview();};
  kind.addEventListener('change',drawFields);for(const input of [continuation,reversal,distance])input.addEventListener('input',preview);drawFields();
  const actions=document.createElement('div');actions.className='interval-actions';const save=button('Save preset','Save interval preset',()=>{});save.type='submit';actions.append(button('Back','Cancel interval edit',()=>{this.mode='manage';this.render();}),save);
  form.append(label('Aggregation',kind),label('Name',name),fields,effective,actions);
  form.addEventListener('submit',event=>{event.preventDefault();try{const next=current();if(saved)this.repository.edit(saved.id,{name:name.value.trim()||aggregationLabel(next),spec:next},this.instrument());else this.repository.add(next,name.value.trim()||aggregationLabel(next),this.instrument());this.mode='manage';this.repositoryError='';this.sync();this.render();}catch(error){this.message(error);}});
  this.content.append(form);kind.focus();
 }
 private navigate(event:KeyboardEvent){
  if(!['ArrowDown','ArrowUp','Home','End'].includes(event.key)||!((event.target as HTMLElement).tagName==='BUTTON'))return;
  const buttons=[...this.content.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')],index=buttons.indexOf(document.activeElement as HTMLButtonElement);if(index<0)return;
  event.preventDefault();const next=event.key==='Home'?0:event.key==='End'?buttons.length-1:(index+(event.key==='ArrowDown'?1:-1)+buttons.length)%buttons.length;buttons[next]?.focus();
 }
 dispose(){this.abort.abort();this.resize?.disconnect();this.dialog.remove();this.element.remove();}
}
