import { catalogueRows, catalogueStates, listingAvailability, observeCatalogue, readFavourites, searchMarkets, toggleFavourite } from './market-catalogue';
import { listingId, listingLabel, venueName, venues, type Listing } from './market-identity';
import { instrumentOf, marketOf, type Series } from './feed/protocol';
import type { FeedClient } from './feed/client';
/** Compact Operate surface: bounded row DOM, exact wire identity, independent discovery states. */
export class ChartMarketPicker {
  readonly element=document.createElement('dialog');
  private search=document.createElement('input');private list=document.createElement('div');private viewport=document.createElement('div');
  private venue=document.createElement('select');private product=document.createElement('select');private sector=document.createElement('select');
  private favourites=document.createElement('button');private status=document.createElement('p');
  private onlyFavourites=false;private rows:Listing[]=[];private active=0;private saved?:Listing;private apply?:(m:Listing)=>void;
  private abort=new AbortController();private release:()=>void;private frame=0;
  constructor(parent:HTMLElement,private feed:FeedClient,private options:{title?:string;eligible?:(listing:Listing)=>boolean}={}){
    this.element.className='chart-market-picker indicator-picker';this.element.setAttribute('aria-label',this.options.title??'Chart market');
    const header=document.createElement('header'),title=document.createElement('h2'),close=document.createElement('button');title.textContent=this.options.title??'Chart market';close.textContent='Close';close.onclick=()=>this.element.close();header.append(title,close);
    this.search.type='search';this.search.placeholder='Symbol, pair, market name or deployer';this.search.setAttribute('aria-label','Search chart markets');this.search.setAttribute('role','combobox');this.search.setAttribute('aria-expanded','true');this.search.setAttribute('aria-controls','chart-market-results');this.search.setAttribute('aria-autocomplete','list');
    const filters=document.createElement('div');filters.className='chart-market-filters';this.favourites.textContent='Favourites';this.favourites.setAttribute('aria-pressed','false');
    this.venue.setAttribute('aria-label','Venue');this.venue.add(new Option('All venues',''));for(const v of venues)this.venue.add(new Option(venueName(v),v));
    this.product.setAttribute('aria-label','Product');for(const [label,value]of [['Spot + Perpetual',''],['Spot','spot'],['Perpetual','perpetual']])this.product.add(new Option(label,value));
    this.sector.setAttribute('aria-label','Sector');for(const v of ['All sectors','Crypto','Commodities','Equities','Indices','FX','Other'])this.sector.add(new Option(v,v==='All sectors'?'':v));
    filters.append(this.favourites,this.venue,this.product,this.sector);
    this.viewport.className='chart-market-viewport';this.viewport.setAttribute('role','listbox');this.viewport.id=`chart-market-results-${crypto.randomUUID()}`;this.search.setAttribute('aria-controls',this.viewport.id);this.list.className='chart-market-results';this.viewport.append(this.list);this.status.className='dialog-status';this.status.setAttribute('role','status');
    const footer=document.createElement('footer'),hint=document.createElement('span'),retry=document.createElement('button');hint.textContent='↑ ↓ select · Enter chart · Esc close';retry.textContent='Refresh catalogue';retry.onclick=()=>this.feed.loadCatalogue();footer.append(hint,retry);
    this.element.append(header,this.search,filters,this.viewport,this.status,footer);parent.append(this.element);
    const opt={signal:this.abort.signal};
    this.search.addEventListener('input',()=>this.filter(),opt);for(const select of [this.venue,this.product,this.sector])select.addEventListener('change',()=>this.filter(),opt);
    this.favourites.addEventListener('click',()=>{this.onlyFavourites=!this.onlyFavourites;this.favourites.setAttribute('aria-pressed',String(this.onlyFavourites));this.filter();},opt);
    this.viewport.addEventListener('scroll',()=>{if(!this.frame)this.frame=requestAnimationFrame(()=>{this.frame=0;this.paint();});},opt);
    this.search.addEventListener('keydown',event=>{if(event.key==='ArrowDown'||event.key==='ArrowUp'){event.preventDefault();this.active=Math.max(0,Math.min(this.rows.length-1,this.active+(event.key==='ArrowDown'?1:-1)));this.viewport.scrollTop=Math.max(0,this.active*48-this.viewport.clientHeight/2);this.paint();}else if(event.key==='Enter'){event.preventDefault();const m=this.rows[this.active];if(m)this.choose(m);}},opt);
    this.release=observeCatalogue(()=>{if(this.element.open)this.filter(false);});
    window.addEventListener('storage',()=>{if(this.element.open)this.filter(false);},opt);
    this.element.addEventListener('close',()=>this.search.setAttribute('aria-expanded','false'),opt);
  }
  open(series:Series,apply:(m:Listing)=>void){
    const info=instrumentOf(series);this.saved=series.instrument??{id:'',venue:series.venue,product:marketOf(series),native:info.native,base:info.base,quote:info.quote,settlement:info.settlement,name:`${info.base}/${info.quote}`,status:'active',sector:'Crypto'};this.saved={...this.saved,id:listingId(this.saved)};
    this.apply=apply;this.search.value='';this.search.setAttribute('aria-expanded','true');this.element.showModal();this.filter();this.search.focus();this.feed.loadCatalogue();
  }
  private filter(reset=true){
    const all=new Map(catalogueRows().map(m=>[m.id,m]));for(const m of [...readFavourites(),...(this.saved?[this.saved]:[])])if(!all.has(m.id))all.set(m.id,{...m,status:listingAvailability(m)});
    const stars=new Set(readFavourites().map(m=>m.id));
    this.rows=searchMarkets([...all.values()].filter(m=>(!this.options.eligible||this.options.eligible(m))&&(!this.venue.value||m.venue===this.venue.value)&&(!this.product.value||m.product===this.product.value)&&(!this.sector.value||m.sector===this.sector.value)&&(!this.onlyFavourites||stars.has(m.id))&&(m.status==='active'||stars.has(m.id)||m.id===this.saved?.id)),this.search.value);
    if(reset){this.active=0;this.viewport.scrollTop=0;}else this.active=Math.min(this.active,Math.max(0,this.rows.length-1));
    this.list.style.height=`${this.rows.length*48}px`;
    const states=catalogueStates(),errors=states.filter(s=>s.error);this.status.textContent=`${this.rows.length.toLocaleString()} markets${states.some(s=>s.state==='loading')?' · Discovering…':''}${errors.length?` · ${errors.map(s=>`${s.source}: ${s.state}`).join(' · ')}`:''}${!this.rows.length?' · No matching markets':''}`;this.status.title=errors.map(s=>`${s.source}: ${s.error}`).join('\n');this.paint();
  }
  private choose(m:Listing){if(m.status!=='active'){this.status.textContent=`${listingLabel(m)} · ${m.status}`;return;}this.apply?.(m);this.element.close();}
  private paint(){
    const stars=new Set(readFavourites().map(m=>m.id)),start=Math.max(0,Math.floor(this.viewport.scrollTop/48)-3),end=Math.min(this.rows.length,start+Math.ceil((this.viewport.clientHeight||384)/48)+6),fragment=document.createDocumentFragment();
    for(let i=start;i<end;i++){
      const m=this.rows[i],row=document.createElement('div'),pick=document.createElement('button'),star=document.createElement('button'),title=document.createElement('strong'),detail=document.createElement('small');
      row.className='chart-market-row';row.style.top=`${i*48}px`;row.setAttribute('role','option');row.id=`${this.viewport.id}-${i}`;row.setAttribute('aria-selected',String(i===this.active));row.dataset.marketId=m.id;
      pick.className='chart-market-pick';pick.type='button';title.textContent=m.name;detail.textContent=`${venueName(m.venue)} · ${m.product==='spot'?'Spot':'Perpetual'}${m.namespace?' · Inverse':''} · ${m.quote}${m.settlement?` / ${m.settlement} settlement`:''}${m.deployer?` · ${m.deployer}`:''} · ${m.sector}${m.status!=='active'?` · ${m.status}`:''}`;pick.append(title,detail);pick.title=`${listingLabel(m)}\nNative ID: ${m.native}\n${m.sectorSource??'Sector unknown'}`;pick.onclick=()=>this.choose(m);
      star.className='chart-market-star';star.type='button';star.setAttribute('aria-label',`${stars.has(m.id)?'Unstar':'Star'} ${listingLabel(m)}`);star.setAttribute('aria-pressed',String(stars.has(m.id)));star.innerHTML='<svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true"><path d="m10 2 2.4 4.9 5.4.8-3.9 3.8.9 5.4-4.8-2.5-4.8 2.5.9-5.4L2.2 7.7l5.4-.8Z" fill="none" stroke="currentColor"/></svg>';star.onclick=()=>{toggleFavourite(m);this.search.focus();};
      row.append(pick,star);fragment.append(row);
    }
    this.list.replaceChildren(fragment);const active=this.rows.length?`${this.viewport.id}-${this.active}`:'';if(active&&this.list.querySelector(`[id="${active}"]`))this.search.setAttribute('aria-activedescendant',active);else this.search.removeAttribute('aria-activedescendant');
  }
  dispose(){this.abort.abort();this.release();cancelAnimationFrame(this.frame);this.element.remove();}
}
