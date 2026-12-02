import { MAP_VENUES, mapSettings, type MapSettings, type MapSourceStatus } from './model';
export class MapControls {
    sources: MapSourceStatus[] = [];
    readonly dialog = document.createElement('dialog');
    private abort = new AbortController();
    constructor(host: HTMLElement, private change: (s: MapSettings) => void, private preparedHistory=false) { this.dialog.className = 'indicator-settings footprint-settings-dialog'; this.dialog.setAttribute('aria-label', 'Liquidation Map settings'); host.append(this.dialog); }
    open(value: unknown) {
        const s = mapSettings(value);
        this.dialog.replaceChildren();
        const form = document.createElement('form');
        form.method = 'dialog';
        form.className = 'indicator-settings-form';
        const fields = document.createElement('div');
        fields.className = 'indicator-settings-fields';
        const header = document.createElement('header');
        const title = document.createElement('h2');
        title.textContent = 'Liquidation Map';
        header.append(title);
        form.append(header, fields);
        const inputs = new Map<string, HTMLInputElement>();
        const field = (key: string, label: string, value: string | boolean) => { const row = document.createElement('label'); row.className = 'indicator-setting-field'; const caption = document.createElement('span'); caption.textContent = label; row.append(caption); const input = document.createElement('input'); input.name = key; if (typeof value === 'boolean') {
            input.type = 'checkbox';
            input.checked = value;
        }
        else {
            input.type = 'number';
            input.value = value;
            input.step = 'any';
        } row.append(input); fields.append(row); inputs.set(key, input); };
        const model=document.createElement('select');model.name='model';model.setAttribute('aria-label','Model type');
        for(const [value,label] of [['conservative','Conservative conditional model'],['estimated-oi','Estimated Liquidations — OI Model'],['observed','Observed positions']]){const option=document.createElement('option');option.value=value;option.textContent=label;model.append(option);}
        model.value=s.model;const modelRow=document.createElement('label');modelRow.className='indicator-setting-field';const modelCaption=document.createElement('span');modelCaption.textContent='Model type';modelRow.append(modelCaption,model);fields.append(modelRow);
        const modelNote=document.createElement('p');modelNote.textContent='Estimated OI follows Binance BTCUSDT USD-M only. Shared default: decreasing leverage weights, bar direction, close entry, 0.5% maintenance, proportional OI closure, all surviving ages.';fields.append(modelNote);
        for (const v of MAP_VENUES)
            field('venue:' + v, v, s.venues.includes(v));
        for (const l of [3, 5, 10, 25, 50, 75, 100])
            field('leverage:' + l, `${l}x leverage`, s.leverage.includes(l));
        for (const [key, label] of [['heatmap','Show heatmap'],['projected','Project current inventory'],['cumulative','Cumulative profile curves'],['poc','Liquidation POC'],['hover','Hover values'],['leverageStrip','Leverage totals'],['stackedProfile','Stack profile by leverage'],['longs', 'Long exposure'], ['shorts', 'Short exposure'], ['observed', 'Observed positions'], ['estimated', 'Model estimates'], ['includeUnknownLeverage', 'Unclassified observed leverage'], ['profile', 'Right-side latest stock profile'], ['profileCrosshair', 'Profile follows crosshair'], ['labels', 'Cell labels']] as const)
            field(key, label, s[key]);
        for (const [key, label] of [['projectionBars','Projection length (chart bars)'],['priceWidth', 'Price grouping (native quote)'], ['resolution', 'Time resolution (ms)'], ['lookback', 'Lookback (ms)'], ['minimum', 'Minimum exposure'], ['opacity', 'Opacity'], ['intensity', 'Intensity'], ['fixedMaximum', 'Fixed colour maximum (0 = automatic)']] as const)
            if(key!=='lookback'||!this.preparedHistory)field(key, key==='fixedMaximum'&&this.preparedHistory?'Colour maximum':label, String(s[key]));
        const note = document.createElement('p');
        note.textContent = (this.preparedHistory?'History follows the visible chart range. Detail adjusts as you zoom. A colour maximum of 0 keeps heatmap intensity stable. ':'')+'Conditional exposure. Observed coverage is a subset. Model scenarios are uncalibrated; cross margin and unknown collateral remain unresolved. Base display is BTC; cross-quote prices retain native venue basis.';
        note.style.fontSize = '10px';
        fields.append(note);
        const units = document.createElement('select');
        units.setAttribute('aria-label', 'Exposure units');
        for (const v of ['BTC', 'native-quote']) {
            const o = document.createElement('option');
            o.value = v;
            o.textContent = v === 'BTC' ? 'BTC base quantity' : 'Native quote at threshold (matching chart quote only)';
            units.append(o);
        }
        units.value = s.units;
        const unitsLabel = document.createElement('label');
        unitsLabel.className = 'indicator-setting-field';
        const unitsCaption = document.createElement('span'); unitsCaption.textContent = 'Exposure units';
        unitsLabel.append(unitsCaption, units); fields.append(unitsLabel);
        for (const [name, leverage, lookback] of [['Swing', [3, 5, 10], 24 * 3600000], ['Scalping', [25, 50, 100], 3600000]] as const) {
            const b = document.createElement('button');
            b.type = 'button';
            b.textContent = this.preparedHistory?`${name} scenarios`:name;
            b.onclick = () => { for (const l of [3, 5, 10, 25, 50, 75, 100])
                inputs.get('leverage:' + l)!.checked = (leverage as readonly number[]).includes(l)&&!(model.value==='estimated-oi'&&l===3); const history=inputs.get('lookback');if(history)history.value = String(lookback); };
            fields.append(b);
        }
        const status = document.createElement('div');
        const statusCaption=document.createElement('p');statusCaption.textContent=this.sources.length?'Current source coverage · all scenarios, unfiltered.':'Waiting for current source coverage.';status.append(statusCaption);
        for (const sample of this.sources) {
            const source=sample.asOf&&Date.now()-sample.asOf>120000?{...sample,state:sample.state+' (stale snapshot)',freshQuantity:0,staleQuantity:sample.staleQuantity+sample.freshQuantity,locatedQuantity:0,coverageProxy:null,locatedCoverageProxy:null}:sample;
            const row = document.createElement('p');
            row.textContent = `${source.venue}: ${source.state} · ${source.asOf ? Math.max(0, Math.round((Date.now() - source.asOf) / 1000)) + 's old' : 'no sample'} · ${source.accounts} accounts · fresh ${source.freshQuantity.toPrecision(3)} BTC · located ${source.locatedQuantity.toPrecision(3)} BTC · stale ${source.staleQuantity.toPrecision(3)} BTC · unknown ${source.unknownQuantity.toPrecision(3)} BTC · coverage ${source.coverageProxy === null ? 'unverified' : (source.coverageProxy * 100).toPrecision(2) + '% captured-position proxy'} · threshold coverage ${source.locatedCoverageProxy == null ? 'unverified' : (source.locatedCoverageProxy * 100).toPrecision(2) + '% proxy'} · ${source.message}${source.unknownBreakdown?' · unlocated reasons '+Object.entries(source.unknownBreakdown).map(([reason,q])=>reason+' '+q.toPrecision(3)+' BTC').join(', '):''}${source.unresolvedCollateralQuantity!==undefined?' · actual account collateral unobserved for '+source.unresolvedCollateralQuantity.toPrecision(3)+' BTC (overlaps scenario quantities)':''}`;
            status.append(row);
        }
        fields.append(status);
        let priorModel=s.model;
        const draftSources=new Map<string,boolean>();
        const syncModel=(changed=false)=>{
            const oi=model.value==='estimated-oi';
            const prepared=this.preparedHistory||oi,lookback=inputs.get('lookback');
            if(lookback)lookback.closest('label')!.style.display=prepared?'none':'';
            note.textContent=(prepared?'History follows the visible chart range. Detail adjusts as you zoom. A colour maximum of 0 keeps heatmap intensity stable. ':'')+(oi?'Estimated liquidation-prone inventory; actual leverage, cross-margin collateral and account balances are unobserved.':'Conditional exposure. Observed coverage is a subset. Model scenarios are uncalibrated; cross margin and unknown collateral remain unresolved.')+' Base display is BTC; quote notional uses the anchored liquidation threshold.';
            if(changed&&oi&&priorModel!=='estimated-oi'){
                for(const l of [3,5,10,25,50,75,100])inputs.get('leverage:'+l)!.checked=l!==3;
                for(const key of ['projected','cumulative','poc','leverageStrip','stackedProfile'])inputs.get(key)!.checked=true;
            }
            for(const key of [...MAP_VENUES.map(v=>'venue:'+v),'observed','estimated','includeUnknownLeverage','leverage:3']){
                const input=inputs.get(key)!;
                if(oi){if(!input.disabled)draftSources.set(key,input.checked);input.checked=key==='venue:binance'||key==='estimated';input.disabled=true;}
                else if(input.disabled){input.disabled=false;input.checked=draftSources.get(key)??input.checked;}
            }
            modelNote.textContent=oi?'Follows the chart: Binance BTCUSDT USD-M perpetual only. Shared default: decreasing leverage weights, bar direction, close entry, 0.5% maintenance, proportional closure, all surviving ages.':'Conservative scenarios are alternatives. Observed positions cover only the selected sources; they are not exchange-wide inventory.';
            priorModel=model.value as MapSettings['model'];
        };
        model.onchange=()=>syncModel(true);syncModel();
        const footer = document.createElement('footer');
        const cancel = document.createElement('button');
        cancel.type = 'button';
        cancel.textContent = 'Cancel';
        cancel.onclick = () => this.dialog.close();
        footer.append(cancel);
        const apply = document.createElement('button');
        apply.type = 'submit';
        apply.textContent = 'Apply';
        apply.className = 'primary';
        footer.append(apply);
        form.append(footer);
        form.onsubmit = e => { e.preventDefault(); const next: any = { ...s, model:model.value, units: units.value, venues: MAP_VENUES.filter(v => inputs.get('venue:' + v)!.checked), leverage: [3, 5, 10, 25, 50, 75, 100].filter(l => inputs.get('leverage:' + l)!.checked) }; for (const [key, input] of inputs)
            if (!key.includes(':'))
                next[key] = input.type === 'checkbox' ? input.checked : Number(input.value); this.change(mapSettings(next)); this.dialog.close(); };
        this.dialog.append(form);
        this.dialog.showModal();
    }
    dispose() { this.abort.abort(); this.dialog.remove(); }
}
