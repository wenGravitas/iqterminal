import type { ChartSettingField, SettingsControl } from './schema';
const recent: string[] = [];
const custom: string[] = [];
const palette = ["#ffffff","#c7c7c7","#858585","#4a4a4a","#202020","#000000","#f4b8b8","#f8d9a0","#b8dfbd","#b6e5e4","#b7c9ef","#dcc0e9","#ad5858","#e1bb62","#58a65c","#52b9c6","#86a4c5","#ab72c5","#e53935","#f2a900","#167260","#008b9a","#2962ff","#7e42b1","#8e2424","#a16c00","#24562c","#23545c","#284477","#4f2a70"];
/** One dismissible top-layer popover per control; no global settings state. */
export function controlPopover(trigger: HTMLButtonElement, content: HTMLElement) {
  content.setAttribute('popover','auto'); content.classList.add('chart-control-popover');
  const position = () => { const r=trigger.getBoundingClientRect(), w=content.offsetWidth, h=content.offsetHeight; content.style.left=`${Math.max(8,Math.min(innerWidth-w-8,r.left))}px`; content.style.top=`${Math.max(8,Math.min(innerHeight-h-8,r.bottom+5))}px`; };
  const close = () => { if(content.matches(':popover-open')) content.hidePopover(); };
  trigger.setAttribute('aria-haspopup','dialog'); trigger.setAttribute('aria-expanded','false');
  trigger.onclick=()=>{ if(content.matches(':popover-open'))close();else{content.showPopover();position();content.querySelector<HTMLElement>('button:not(:disabled),input')?.focus();} };
  content.addEventListener('toggle',()=>trigger.setAttribute('aria-expanded',String(content.matches(':popover-open'))));
  content.addEventListener('keydown',event=>{if(event.key==='Enter'&&event.target instanceof HTMLInputElement&&event.target.type!=='color'){event.preventDefault();event.stopPropagation();if(event.target.checkValidity()){close();trigger.focus();}else event.target.reportValidity();return;}if(event.key==='Escape'){event.preventDefault();event.stopPropagation();close();trigger.focus();}});
  // A popover stays inside its owner in DOM for modal focus and disposal.
  const scroll=(event:Event)=>{if(event.target instanceof Node&&content.contains(event.target))return;close();};
  const observer=new ResizeObserver(()=>{if(content.matches(':popover-open'))position();});observer.observe(content);
  window.addEventListener('resize',close); document.addEventListener('scroll',scroll,true);
  return { close, dispose:()=>{close();window.removeEventListener('resize',close);document.removeEventListener('scroll',scroll,true);observer.disconnect();content.remove();} };
}
export function visualColorControl(value: unknown, label: string, changed: () => void, allowAuto=false): SettingsControl {
  let color=String(value??''), disabled=false,invalid=false;
  const element=document.createElement('span');element.className='chart-setting-color';
  const trigger=document.createElement('button');trigger.type='button';trigger.className='chart-color-swatch';trigger.setAttribute('aria-label',label);trigger.title=`Choose ${label.toLowerCase()}`;
  const pop=document.createElement('div');pop.className='chart-color-palette';pop.setAttribute('role','dialog');pop.setAttribute('aria-label',`${label} palette`);
  const title=document.createElement('strong');title.textContent=label;pop.append(title);

  const refresh=()=>{trigger.style.setProperty('--swatch',color||'transparent');trigger.textContent=color?'':'Auto';trigger.dataset.automatic=String(!color);for(const b of pop.querySelectorAll<HTMLButtonElement>('[data-color]'))b.setAttribute('aria-pressed',String(b.dataset.color?.toLowerCase()===color.toLowerCase()||!!color&&b.dataset.color?.toLowerCase()==='#'+expanded().slice(0,6).toLowerCase()));};
  const remember=()=>{if(!color)return;const index=recent.indexOf(color);if(index>=0)recent.splice(index,1);recent.unshift(color);recent.length=Math.min(12,recent.length);};
  const choose=(next:string)=>{invalid=false;hex.setCustomValidity('');color=next;refresh();remember();sync();changed();};
  const colorButton=(next:string,name:string)=>{const b=document.createElement('button');b.type='button';b.className='chart-palette-swatch';b.style.setProperty('--swatch',next||'transparent');b.dataset.color=next;b.title=name;b.setAttribute('aria-label',name);b.onclick=()=>{const full=expanded();choose(name.startsWith('Colour ')&&next.length===7&&full.length===8?next+full.slice(6):next);};return b;};
  if(allowAuto){const auto=colorButton('','Automatic colour');auto.textContent='Auto';auto.classList.add('chart-color-auto');pop.append(auto);}
  const grid=document.createElement('div');grid.className='chart-palette-grid';for(const c of palette)grid.append(colorButton(c,`Colour ${c}`));pop.append(grid);
  const recentGroup=document.createElement('div');recentGroup.className='chart-palette-grid';const customGroup=document.createElement('div');customGroup.className='chart-palette-grid';
  const recentTitle=document.createElement('span');recentTitle.textContent='Recent';const customTitle=document.createElement('span');customTitle.textContent='Custom colours';pop.append(recentTitle,recentGroup,customTitle,customGroup);
  const renderSaved=()=>{recentGroup.replaceChildren(...recent.map(c=>colorButton(c,`Recent ${c}`)));customGroup.replaceChildren(...custom.map(c=>colorButton(c,`Custom ${c}`)));recentTitle.hidden=!recent.length;customTitle.hidden=!custom.length;refresh();};
  pop.addEventListener('beforetoggle',event=>{if((event as ToggleEvent).newState==='open')renderSaved();});
  const details=document.createElement('details'),summary=document.createElement('summary');summary.textContent='Custom colour…';
  const picker=document.createElement('input');picker.type='color';picker.setAttribute('aria-label',`${label} custom picker`);
  const hex=document.createElement('input');hex.type='text';hex.maxLength=9;hex.spellcheck=false;hex.setAttribute('aria-label',`${label} HEX`);hex.placeholder='#RRGGBB';
  const rgb=document.createElement('div');rgb.className='chart-color-rgb';const channels=['Red','Green','Blue'].map(name=>{const input=document.createElement('input');input.type='number';input.min='0';input.max='255';input.setAttribute('aria-label',`${label} ${name}`);rgb.append(input);return input;});
  const alpha=document.createElement('input');alpha.type='range';alpha.min='0';alpha.max='100';alpha.setAttribute('aria-label',`${label} colour opacity`);const alphaValue=document.createElement('output');
  const alphaLabel=document.createElement('label');alphaLabel.textContent='Colour opacity';alphaLabel.append(alpha,alphaValue);
  const expanded=()=>{const raw=color.slice(1),full=raw.length<5?[...raw].map(c=>c+c).join(''):raw;return /^([\da-f]{6}|[\da-f]{8})$/i.test(full)?full:'000000';};
  const sync=()=>{const full=expanded();picker.value='#'+full.slice(0,6);hex.value=color;channels.forEach((input,i)=>input.value=String(parseInt(full.slice(i*2,i*2+2),16)));alpha.value=String(Math.round((full.length===8?parseInt(full.slice(6),16)/255:1)*100));alphaValue.value=alpha.value+'%';};
  picker.oninput=()=>{const full=expanded();choose(picker.value+(full.length===8?full.slice(6):''));};
  hex.oninput=()=>{if(allowAuto&&hex.value===''){choose('');return;}invalid=!/^#(?:[\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})$/i.test(hex.value);hex.setCustomValidity(invalid?'Enter a valid HEX colour.':'');if(/^#(?:[\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})$/i.test(hex.value)){choose(hex.value);}else changed();};
  for(const input of channels)input.oninput=()=>{if(channels.some(i=>!i.checkValidity()||!i.value)){changed();return;}const full=expanded();choose('#'+channels.map(i=>Number(i.value).toString(16).padStart(2,'0')).join('')+(full.length===8?full.slice(6):''));};
  alpha.oninput=()=>{choose('#'+expanded().slice(0,6)+(Number(alpha.value)===100?'':Math.round(Number(alpha.value)*255/100).toString(16).padStart(2,'0')));};
  const save=document.createElement('button');save.type='button';save.textContent='Save custom colour';save.onclick=()=>{if(color&&!custom.includes(color)){custom.unshift(color);custom.length=Math.min(12,custom.length);}renderSaved();};
  details.append(summary,picker,hex,rgb,alphaLabel,save);details.addEventListener('toggle',sync);pop.append(details);element.append(trigger,pop);
  const owner=controlPopover(trigger,pop);refresh();sync();
  return {element,read:()=>invalid?hex.value:channels.some(i=>!i.checkValidity()||!i.value)?undefined:color,write:next=>{invalid=false;hex.setCustomValidity('');color=String(next??'');refresh();sync();},disable:next=>{disabled=next;trigger.disabled=disabled;if(disabled)owner.close();},dispose:owner.dispose};
}
export function rangeControl(field:ChartSettingField,value:unknown,changed:()=>void):SettingsControl {
  const element=document.createElement('span');element.className='chart-setting-slider';const input=document.createElement('input');input.type='range';input.setAttribute('aria-label',field.label);const output=document.createElement('output');
  const scale=field.presentation?.scale??1,unit=field.presentation?.unit??'%';
  input.min=String((field.min??0)*scale);input.max=String((field.max??1)*scale);input.step=String((field.step??(scale===100?.01:1))*scale);
  let current=Number(value);const show=()=>{input.value=String(current*scale);output.value=`${Number((current*scale).toFixed(2))}${unit}`;input.setAttribute('aria-valuetext',output.value);};
  input.oninput=()=>{current=input.valueAsNumber/scale;show();changed();};element.append(input,output);show();
  return {element,read:()=>current,write:next=>{current=Number(next);show();},disable:next=>{input.disabled=next;}};
}
export function choiceControl(field:ChartSettingField,value:unknown,changed:()=>void):SettingsControl {
  const element=document.createElement('span');element.className='chart-visual-choice';const trigger=document.createElement('button');trigger.type='button';trigger.setAttribute('aria-label',field.label);
  const menu=document.createElement('div');menu.setAttribute('role','dialog');menu.setAttribute('aria-label',`${field.label} choices`);menu.className='chart-choice-menu';let current=value;
  const variant=field.presentation?.type;const options=field.options?.map(o=>({...o}))??(variant==='width'?(field.step===.5?[1,1.5,2,2.5,3,4]:[1,2,3,4]).filter(v=>(field.min===undefined||v>=field.min)&&(field.max===undefined||v<=field.max)).map(v=>({value:v,label:`${v} px`})):[10,12,14,16,18,20,24].filter(v=>(field.min===undefined||v>=field.min)&&(field.max===undefined||v<=field.max)).map(v=>({value:v,label:String(v)})));
  const paint=(button:HTMLButtonElement,next:unknown,text:string)=>{button.replaceChildren();if(variant==='gradient'){const gradient=document.createElement('span');gradient.className='chart-choice-gradient';const option=field.options?.find(o=>o.value===next);gradient.style.setProperty('--gradient',option?.preview??'');gradient.style.setProperty('--gradient-light',option?.previewLight??option?.preview??'');button.append(gradient);}if(variant==='width'||variant==='pattern'){const line=document.createElement('span');line.className='chart-choice-line';line.style.borderTopWidth=variant==='width'?`${Number(next)}px`:'2px';line.style.borderTopStyle=variant==='pattern'?String(next):'solid';button.append(line);}const name=document.createElement('span');name.textContent=text;button.append(name);};
  const owner=controlPopover(trigger,menu);
  const render=()=>{const choices=[...options];if(!choices.some(o=>o.value===current))choices.push({value:current as string|number|boolean,label:`${current}${variant==='width'?' px':''} · saved`});menu.replaceChildren();for(const option of choices){const button=document.createElement('button');button.type='button';button.setAttribute('aria-label',option.label);button.setAttribute('aria-pressed',String(option.value===current));paint(button,option.value,option.label);button.onclick=()=>{current=option.value;render();changed();owner.close();trigger.focus();};menu.append(button);}paint(trigger,current,choices.find(o=>o.value===current)?.label??String(current));};
  element.append(trigger,menu);render();return{element,read:()=>current,write:next=>{current=next;render();},disable:next=>{trigger.disabled=next;if(next)owner.close();},dispose:owner.dispose};
}

export function segmentedControl(field:ChartSettingField,value:unknown,changed:()=>void):SettingsControl {
  const element=document.createElement('span');element.className='chart-setting-segments';element.setAttribute('role','group');element.setAttribute('aria-label',field.label);let current=value;
  if(field.kind==='boolean'){const button=document.createElement('button');button.type='button';button.textContent=field.key.endsWith('bold')?'B':field.key.endsWith('italic')?'I':field.label;button.title=field.label;button.setAttribute('aria-label',field.label);if(field.key.endsWith('bold'))button.style.fontWeight='bold';if(field.key.endsWith('italic'))button.style.fontStyle='italic';const sync=()=>button.setAttribute('aria-pressed',String(current===true));button.onclick=()=>{current=current!==true;sync();changed();};element.append(button);sync();return{element,read:()=>current,write:next=>{current=next;sync();},disable:next=>button.disabled=next};}
  const options=field.options??[];
  const buttons=options.map(option=>{const button=document.createElement('button');button.type='button';button.textContent=option.label;button.title=option.label;button.setAttribute('aria-label',`${field.label}: ${option.label}`);button.onclick=()=>{current=option.value;sync();changed();};element.append(button);return{button,option};});
  const sync=()=>{for(const {button,option} of buttons)button.setAttribute('aria-pressed',String(current===option.value));};sync();
  return{element,read:()=>current,write:next=>{current=next;sync();},disable:next=>buttons.forEach(({button})=>button.disabled=next)};
}
export function unitControl(field:ChartSettingField,value:unknown,changed:()=>void):SettingsControl {
  const element=document.createElement('span');element.className='chart-setting-unit';const input=document.createElement('input');const scale=field.presentation?.scale??1;let current=Number(value);
  const date=field.presentation?.type==='datetime';input.type=date?'datetime-local':'number';input.setAttribute('aria-label',field.label);
  if(!date){if(field.min!==undefined)input.min=String(field.min*scale);if(field.max!==undefined)input.max=String(field.max*scale);input.step=field.step===undefined?'any':String(field.step*scale);}else input.step='.001';
  const write=(next:unknown)=>{current=Number(next);input.value=date?(Number.isFinite(current)&&Math.abs(current/scale)<=8640000000000000?new Date(current/scale).toISOString().slice(0,23):''):String(current*scale);};
  input.oninput=()=>{current=date?Date.parse(input.value+'Z')*scale:input.valueAsNumber/scale;changed();};const unit=document.createElement('span');unit.textContent=date?'UTC':field.presentation?.unit??'';element.append(input,unit);write(value);
  return{element,read:()=>current,write,disable:next=>input.disabled=next};
}
