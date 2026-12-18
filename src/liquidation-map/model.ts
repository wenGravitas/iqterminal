import { exposurePaletteName, type ExposurePalette } from './palettes';
export const LIQUIDATION_MAP_ID = 'native.liquidation-map';
export const MAP_VENUES = ['hyperliquid', 'lighter', 'binance', 'bybit', 'coinbase'] as const;
export type MapVenue = typeof MAP_VENUES[number];
/** R2 leverage layers are disjoint allocations, unlike conservative scenarios. */
export function isOiInventory(value:{modelVersion:string}) {return /^estimated-oi-v1:[a-f0-9]{64}$/.test(value.modelVersion);}
export interface MapSettings {
    palette: ExposurePalette;
    model: 'conservative' | 'estimated-oi' | 'observed';
    heatmap:boolean;
    projected:boolean;
    projectionBars:number;
    cumulative:boolean;
    poc:boolean;
    hover:boolean;
    leverageStrip:boolean;
    stackedProfile:boolean;
    venues: MapVenue[];
    longs: boolean;
    shorts: boolean;
    observed: boolean;
    estimated: boolean;
    leverage: number[];
    includeUnknownLeverage: boolean;
    priceWidth: number;
    resolution: number;
    lookback: number;
    minimum: number;
    opacity: number;
    intensity: number;
    fixedMaximum: number;
    scaling: 'adaptive' | 'fixed' | 'rolling';
    fixedQuote: number;
    fixedBtc: number;
    profile: boolean;
    profileCrosshair: boolean;
    units: 'BTC' | 'native-quote';
    labels: boolean;
}
const n = (v: unknown, f: number, min: number, max: number) => typeof v === 'number' && Number.isFinite(v) ? Math.max(min, Math.min(max, v)) : f;
// Explicit preset only. Restoring a saved model must retain its visual settings.
export function estimatedOiPreset(): MapSettings {
    return mapSettings({model:'estimated-oi', palette:'heat', projected:false, priceWidth:50, resolution:300000,
        opacity:.85, units:'native-quote', minimum:0});
}

export function mapSettings(value: unknown): MapSettings { const r = value && typeof value === 'object' ? value as Partial<MapSettings> : {}; const defaultLeverage=r.model==='estimated-oi'?[5,10,25,50,75,100]:[3,5,10,25,50,100]; return {
    scaling: r.scaling==='fixed'||r.scaling==='rolling'?r.scaling:'adaptive',
    fixedQuote:n(r.fixedQuote,10_000_000,1,1e12),
    fixedBtc:n(r.fixedBtc,100,.000001,1e9),
    palette: exposurePaletteName(r.palette), heatmap:r.heatmap!==false,projected:r.projected===true,projectionBars:Math.round(n(r.projectionBars,6,1,100)),cumulative:r.cumulative??r.model==='estimated-oi',poc:r.poc??r.model==='estimated-oi',hover:r.hover!==false,leverageStrip:r.leverageStrip??r.model==='estimated-oi',stackedProfile:r.stackedProfile??r.model==='estimated-oi',model:r.model==='estimated-oi'||r.model==='observed'?r.model:'conservative', venues: MAP_VENUES.filter(v => (Array.isArray(r.venues) ? r.venues : ['hyperliquid', 'lighter', 'binance', 'bybit']).includes(v)), longs: r.longs !== false, shorts: r.shorts !== false, observed: r.observed !== false, estimated: r.estimated !== false, leverage: r.model==='estimated-oi' ? [5, 10, 25, 50, 75, 100] : [3, 5, 10, 25, 50, 75, 100].filter(l => (Array.isArray(r.leverage) ? r.leverage : defaultLeverage).includes(l)), includeUnknownLeverage: r.includeUnknownLeverage !== false, priceWidth: n(r.priceWidth, 100, 1, 10000), resolution: Math.round(n(r.resolution, 60000, 10000, 3600000)), lookback: n(r.lookback, 4 * 3600000, 60000, 7 * 86400000), minimum: n(r.minimum, .01, 0, 1e9), opacity: n(r.opacity, .6, .05, 1), intensity: n(r.intensity, 1, .1, 10), fixedMaximum: n(r.fixedMaximum, 0, 0, 1e12), profile: r.profile !== false, profileCrosshair: r.profileCrosshair === true, units: r.units === 'native-quote' ? 'native-quote' : 'BTC', labels: r.labels === true }; }
export interface MapCell {
    exposureId?:string;
    freshUntil?:number;
    sourceTimeQuality?:string;
    sourceTime?:number;
    receivedAt?:number;
    markSourceTime?:number;
    markReceivedAt?:number;
    retirementState?:string;
    instrumentId?: string;
    low: number;
    high: number;
    quantity: number;
    side: 'long' | 'short';
    venue: MapVenue;
    kind: 'observed' | 'estimated';
    scenario: string;
    leverage: number | null;
    quote: string;
    nativePrice: number;
    quoteVerified?:boolean;
    modelVersion: string;
    riskVersion: string;
}
export interface MapColumn {
    validUntil?:number;
    historyVersion?:number;
    resolution?:number;
    at: number;
    availableAt: number;
    revision: number;
    cells: MapCell[];
    quality: string[];
    sources?: MapSourceStatus[];
    scenarioCatalog?: Array<{
        venue: MapVenue;
        id: string;
        leverage: number;
    }>;
}
export interface MapSourceStatus {
    venue: MapVenue;
    state: string;
    message: string;
    asOf: number | null;
    accounts: number;
    freshQuantity: number;
    staleQuantity: number;
    locatedQuantity: number;
    oi: number | null;
    coverageProxy: number | null;
    mark?:{kind:string;sourceTime:number;receivedAt:number;sourceTimeQuality:string;reason?:string};
    quarantinedQuantity?:number;
    locatedCoverageProxy?: number | null;
    longCoverageProxy?: number | null;
    shortCoverageProxy?: number | null;
    unknownQuantity: number;
    unknownBreakdown?:Record<string,number>;
    unresolvedCollateralQuantity?:number;
    quote: string;
}
export interface MapPayload {
    /** Validated partial history; remaining pages are still loading. */
    historyLoading?: boolean;
    /** Explicit coverage fallback; from/to describe the admitted, shorter window. */
    historyLimited?: boolean;
    profile?:MapColumn;
    historyVersion?:number;
    version: 1;
    generation?: number;
    modelVersion?: string;
    quantityUnit?: 'BTC';
    valuationBasis?: string;
    timeAggregation?: 'as-of';
    columns: MapColumn[];
    sources: MapSourceStatus[];
    head: number;
    next: number | null;
    from: number;
    to: number;
    resolution: number;
    priceWidth: number;
    semantics: 'conditional-exposure';
    asOf: number;
    acquisition?: {lodAttempts?:number;attemptWorkerElapsedMs?:number;workerElapsedMs:number;requests:number;headersMs:number;bodyMs:number;decodeMs:number;bytes:number;cache:'warm'|'network';serverTimings?:string[]};
}
export type MapCommand = {
    type: 'liquidation-map-subscribe' | 'liquidation-map-update';
    id: string;
    from: number;
    to: number;
    settings: MapSettings;
    instrument?: string;
    viewport?: Omit<import('./tile-client').HeatmapViewport,'from'|'to'>;
} | {
    type: 'liquidation-map-unsubscribe' | 'liquidation-map-ack';
    id: string;
};
export type MapBatch = {
    type: 'liquidation-map-batch';
    ids: string[];
    payload?: MapPayload;
    wire?: import('./wire').MapWire;
    currentProfile?: import('./current-profile').HeatmapCurrentProfile;
    currentError?:string;
    tileView?: import('./tile-client').HeatmapViewData;
    tileWire?: import('./tile-wire').HeatmapViewWire;
    error?: string;
};

/** Latest information available at the inspection timestamp; never event-time lookahead. */
export function mapColumnAt(columns: readonly MapColumn[], at: number): MapColumn | undefined {
    let low=0, high=columns.length;
    while(low<high){const middle=(low+high)>>>1;if(columns[middle].availableAt<=at)low=middle+1;else high=middle;}
    return low ? columns[low-1] : undefined;
}

/** A stock snapshot remains the last available information until its successor
 * or freshness limit; requesting a finer bucket must not create artificial gaps. */
export function mapColumnEnd(column:MapColumn,next:MapColumn|undefined,resolution:number){
    return Math.min(column.validUntil??Infinity,column.availableAt+Math.max(column.resolution??resolution,120000),next?.availableAt??Infinity);
}

/** Latest profile only: historical stock remains immutable as-observed. */
const profileCache=new WeakMap<MapColumn,{from:number;until:number;value:MapColumn}>();
export function freshProfile(column:MapColumn|undefined,now=Date.now()):MapColumn|undefined {
    if(!column)return;
    const cached=profileCache.get(column);if(cached&&now>=cached.from&&now<cached.until)return cached.value;
    let until=Infinity;
    const cells=column.cells.filter(c=>{const expiry=Math.min(c.freshUntil??column.availableAt+120000,c.markSourceTime===undefined?Infinity:Math.min(c.markSourceTime,c.markReceivedAt??c.markSourceTime)+15000);if(now>=expiry)return false;until=Math.min(until,expiry);return true;});
    const value={...column,cells};profileCache.set(column,{from:now,until,value});return value;
}

/** Completed windows replace provisional geometry, including locally compacted
 * snapshots. Partial pages retain admitted history; exact-time revisions win. */
export function mergeMapColumns(previous:MapColumn[],payload:MapPayload):MapColumn[]{
    const incoming=new Map(payload.columns.map(column=>[column.availableAt,column]));
    const retained=new Map(previous.filter(column=>payload.historyLoading||column.availableAt<payload.from||column.availableAt>=payload.to||
        (incoming.has(column.availableAt)&&column.revision>incoming.get(column.availableAt)!.revision)).map(column=>[column.availableAt,column]));
    for(const column of payload.columns){
        const old=retained.get(column.availableAt);
        if(!old||column.revision>=old.revision)retained.set(column.availableAt,{...column,resolution:payload.resolution});
    }
    return [...retained.values()].sort((a,b)=>a.availableAt-b.availableAt).slice(-2048);
}
