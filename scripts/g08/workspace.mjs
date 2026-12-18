export const scenarios = {
  light: [['volume','daily-vwap']],
  typical: [['daily-vwap','multi-venue-cvd','raw-open-interest','net-longs-shorts-estimated','liquidations']],
  heavy: [['footprint','liquidation-map']],
  four: [['daily-vwap'],['volume'],['liquidations'],['raw-open-interest']],
  eight: [['daily-vwap'],['volume'],['liquidations'],['raw-open-interest'],
          ['net-longs-shorts-estimated'],['daily-vwap'],['volume'],['multi-venue-cvd']],
};

export function workspace(name, selections) {
  const count = scenarios[name].length;
  const rows = count === 1 ? 1 : 2;
  const panels = {}, data = [];
  for (let i=0; i<count; i++) {
    const id = 'chart-perf-'+i;
    const params = selections?.[i] ?? { venue:'binance', market:'perpetual',
      interval:['5m','15m','1h','1m'][i%4], type:'candle', studies:[], indicators:[] };
    panels[id] = { id, contentComponent:'candle', tabComponent:'compact-chart',
      title:'Candles', params, minimumWidth:220, minimumHeight:140 };
    const leaf = {type:'leaf', data:{views:[id],activeView:id,id:String(i+1)}, size:900/rows};
    if (rows===1) data.push({...leaf,size:1800});
    else {
      if (!(i%rows)) data.push({type:'branch',size:1800*rows/count,data:[]});
      data.at(-1).data.push(leaf);
    }
  }
  return {version:5,layout:{grid:{root:{type:'branch',data,size:900},width:1800,height:900,
    orientation:'HORIZONTAL'},panels,activeGroup:'1'}};
}
