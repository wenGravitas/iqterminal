import type {Listing} from '../market-identity';
import { TICKER_BATCH_LIMIT, TICKER_MAX_WIDGETS, TickerPipeline, tickerConfig,tickerSourceIdentity,tickerMarketLabel, type ClassifiedTrade, type TickerBatch } from '../ticker/model';
import type { Status } from './protocol';
import type { Market, ConnectionKey } from './protocol';
import type { ExecutionFeed } from './bybit-service';
type ExecutionFeeds = ExecutionFeed | Partial<Record<Market | ConnectionKey, ExecutionFeed>>;
interface Subscriber { id: string; configRevision: number; gaps: number; generation: number; pipeline: TickerPipeline; pending: ClassifiedTrade[]; status: Status; marketStatuses: Map<ConnectionKey,Status>; dirty: boolean; dropped: number; inFlight?: number; releases: (() => void)[];binding:number;retryAt:number }
/** Classify off the UI thread; one shared execution service also owns footprints. */
export class TickerService {
  private subscribers = new Map<string, Subscriber>(); private generation = 0; private batch = 0; private publishedRecords = 0;
  private timer?: ReturnType<typeof setInterval>;
  private retriedFeeds=new WeakMap<ExecutionFeed,number>();
  constructor(private executions: ExecutionFeeds, private emit: (e: TickerBatch) => void, private now = Date.now,private native?:(listing:Listing)=>{feed:ExecutionFeed;instrument:Listing}|undefined) {}
  subscribe(id: string, value: unknown, configRevision = 0) {
    this.unsubscribe(id); if (this.subscribers.size >= TICKER_MAX_WIDGETS) return;
    const config = tickerConfig(value), selectedMarkets = config.markets;
    const marketStatuses = new Map<ConnectionKey,Status>(selectedMarkets.map(market => [market,{state:'loading',message:`Waiting for ${tickerMarketLabel(config,market)} prints`,lastUpdate:0}]));
    const s: Subscriber = { id, configRevision, gaps: 0, generation: ++this.generation, pipeline: new TickerPipeline(config,this.now()), pending: [], status: { state: 'loading', message: selectedMarkets.length ? 'Collecting reported prints…' : 'Select a supported market', lastUpdate: 0 }, marketStatuses, dirty: true, dropped: 0, releases: [],binding:0,retryAt:-Infinity };
    this.subscribers.set(id,s);
    this.attach(s);
    s.status=this.combinedStatus(s);
    if (!this.timer) this.timer = setInterval(() => this.flush(),100);
    this.flush();
  }
  private attach(s:Subscriber){
    const id=s.id,config=s.pipeline.config,selectedMarkets=config.markets,binding=++s.binding;
    for (const market of selectedMarkets) {
      const resolved=config.instrument?this.native?.(config.instrument):undefined;
      if(resolved){s.pipeline.config=tickerConfig({...s.pipeline.config,instrument:resolved.instrument});}
      const feed = config.instrument&&this.native?resolved?.feed:this.executionFeed(market);
      if (!feed) { s.marketStatuses.set(market,{state:'failed',message:`${tickerMarketLabel(config,market)} execution feed is unavailable`,lastUpdate:0});continue; }
      const consumerId = selectedMarkets.length === 1 ? id : `${id}:${market.startsWith('binance:')?market.split(':')[1]:market}`;
      s.releases.push(feed.subscribeExecutions(consumerId, (trades,status,liveSince) => {
        if (this.subscribers.get(id) !== s||s.binding!==binding) return;
        const previous=s.marketStatuses.get(market);if(previous?.state==='live'&&status.state!=='live')s.gaps++;
        s.marketStatuses.set(market,status);s.status=this.combinedStatus(s);s.dirty=true;
        for (const trade of trades) { const record = s.pipeline.accept(trade,this.now(),liveSince); if (!record) continue;
          if (s.pending.length === TICKER_BATCH_LIMIT) { s.pending.shift(); s.dropped++; }
          s.pending.push(record);
        }
      }));
    }
  }
  retry(id:string){
    const s=this.subscribers.get(id);if(!s)return;
    if(s.pipeline.config.instrument){this.retryNative(id);return;}
    if(this.now()-s.retryAt<1000)return;s.retryAt=this.now();
    for(const market of s.pipeline.config.markets){
      if(!['failed','stale','reconnecting'].includes(s.marketStatuses.get(market)?.state??''))continue;
      const feed=this.executionFeed(market);if(!feed?.retry||this.now()-(this.retriedFeeds.get(feed)??-Infinity)<1000)continue;
      this.retriedFeeds.set(feed,this.now());feed.retry();
    }
    s.status=this.combinedStatus(s);s.dirty=true;this.flush();
  }
  retryNative(id:string){
    const s=this.subscribers.get(id);if(!s?.pipeline.config.instrument||this.now()-s.retryAt<1000)return;
    s.retryAt=this.now();s.binding++;for(const release of s.releases)release();s.releases=[];this.attach(s);s.status=this.combinedStatus(s);s.dirty=true;this.flush();
  }
  recoverNative(ready:(listing:Listing)=>boolean){for(const s of this.subscribers.values())if(s.pipeline.config.instrument&&s.status.state==='failed'&&ready(s.pipeline.config.instrument))this.retryNative(s.id);}
  private executionFeed(market:ConnectionKey):ExecutionFeed|undefined {
    const source=this.executions as ExecutionFeed & Partial<Record<Market|ConnectionKey,ExecutionFeed>>;
    if(typeof source.subscribeExecutions==='function')return market==='binance:perpetual'?source:undefined;
    return source[market]??(market==='binance:spot'?source.spot:market==='binance:perpetual'?source.perpetual:undefined);
  }
  private combinedStatus(s:Subscriber):Status {
    const statuses=[...s.marketStatuses.entries()];if(!statuses.length)return {state:'loading',message:'Select a supported market',lastUpdate:0};
    const priority:Record<Status['state'],number>={failed:5,stale:4,reconnecting:3,loading:2,live:1};
    statuses.sort((a,b)=>priority[b[1].state]-priority[a[1].state]);const state=statuses[0]![1].state;
    const live=s.marketStatuses.size>0&&[...s.marketStatuses.values()].every(item=>item.state==='live');
    const markets=[...s.marketStatuses.keys()].map(market=>tickerMarketLabel(s.pipeline.config,market));
    const lastUpdate=Math.max(0,...[...s.marketStatuses.values()].map(item=>item.lastUpdate));
    const message=live?`Direct venues · ${markets.join(' + ')} session prints · no backfill${s.gaps?` · ${s.gaps} connection gap(s)`:''}`:statuses.map(([market,item])=>`${tickerMarketLabel(s.pipeline.config,market)}: ${item.message}`).join(' · ');
    return {state:live?'live':state,message,lastUpdate};
  }
  update(id: string, value: unknown, configRevision: number) {
    const s = this.subscribers.get(id); if (!s) return; const config = tickerConfig(value);
    if (tickerSourceIdentity(config) !== tickerSourceIdentity(s.pipeline.config)) { this.subscribe(id,config,configRevision); return; }
    s.pipeline.config = config; s.configRevision = configRevision; s.generation = ++this.generation; s.inFlight = undefined; s.pending = []; s.dirty = true; this.flush();
  }
  ack(id: string, generation: number, batchId: number) { const s = this.subscribers.get(id); if (s?.generation === generation && s.inFlight === batchId) { s.inFlight = undefined; this.flush(); } }
  flush() { for (const s of this.subscribers.values()) {
    if (s.inFlight || !s.dirty) continue;
    const records = s.pending.splice(0); s.dirty = false;
    // Buffered data can still paint; freshness is rechecked by the notification service on arrival.
    this.publishedRecords += records.length; s.inFlight = ++this.batch; this.emit({ type: 'ticker-batch', ids: [s.id], configRevision: s.configRevision, generation: s.generation, batchId: s.inFlight, records, status: s.status, dropped: s.dropped });
  } }
  unsubscribe(id: string) { const s = this.subscribers.get(id); this.subscribers.delete(id); s?.releases.forEach(release=>release()); if (!this.subscribers.size) { clearInterval(this.timer); this.timer = undefined; } }
  diagnostics() { return { publishedBatches: this.batch, publishedRecords: this.publishedRecords, widgets: this.subscribers.size, subscribers: [...this.subscribers.values()].map(s => ({ id: s.id, pending: s.pending.length, retained: s.pipeline.retained.length, inFlight: Boolean(s.inFlight), dropped: s.dropped })) }; }
  dispose() { for (const id of [...this.subscribers.keys()]) this.unsubscribe(id); }
}
