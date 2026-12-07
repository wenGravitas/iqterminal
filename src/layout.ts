import { validBorderState } from './workspaces/border-state';
import type { SerializedDockview } from 'dockview-core';
import { validSeries } from './feed/protocol';
import { orderBookSettings,migrateOrderBookPanel } from './order-book/settings';
import { validMarketComparisonConfig } from './market-comparison/model';
export const LAYOUT_VERSION=13;
export const STORAGE_KEY='basis.layout.v1';export const PANEL_BUDGET=8;
function emptyPlainObject(value:unknown):boolean{
  if(value===null||typeof value!=='object'||Array.isArray(value))return false;
  const prototype=Object.getPrototypeOf(value);
  return (prototype===Object.prototype||prototype===null)&&Object.keys(value).length===0;
}
export function restoreValue(raw:string|null):SerializedDockview|null {
  if(!raw||raw.length>100000)return null;
  try {const saved=JSON.parse(raw);if(![1,2,3,4,5,6,7,8,9,10,11,12,13].includes(saved.version)||!saved.layout||typeof saved.layout!=='object')return null;const l=saved.layout as SerializedDockview;
    if(!l.panels||typeof l.panels!=='object'||Array.isArray(l.panels)||!l.grid||Object.keys(l.panels).length>PANEL_BUDGET+31)return null;
    if(l.floatingGroups?.length||l.popoutGroups?.length)return null;
    let charts=0, comparisons=0, editors=0, tickers=0, watches=0, depthMatrices=0, liquidations=0, trading=0, tradingWidgets=0, journals=0, soundLabs=0;
    for(const [id,p] of Object.entries(l.panels)){
      if(saved.version>=13&&id==='sound-lab'&&p.contentComponent==='sound-lab'&&(p.params===undefined||emptyPlainObject(p.params))){soundLabs++;continue;}
      if(saved.version>=12&&id==='global-alerts'&&p.contentComponent==='global-alerts'&&(p.params===undefined||emptyPlainObject(p.params))){continue;}
      if(id==='global-journal'&&p.contentComponent==='global-journal'&&(p.params===undefined||emptyPlainObject(p.params))){journals++;continue;}
      if(p.contentComponent==='candle'&&/^chart-[a-z0-9-]+$/i.test(id)&&validSeries(p.params)&&['candle','footprint'].includes((p.params as {type?:string})?.type ?? '')){charts++;continue;}
      if(saved.version>=6&&/^market-comparison-[a-z0-9-]+$/i.test(id)&&p.contentComponent==='market-comparison'&&validMarketComparisonConfig(p.params)){comparisons++;continue;}
      if(saved.version>=7&&id==='hyperliquid-trading'&&p.contentComponent==='hyperliquid-trading'&&(p.params===undefined||emptyPlainObject(p.params))){trading++;continue;}
      if(saved.version>=11&&id==='trading-accounts'&&p.contentComponent==='trading-foundation'&&(p.params===undefined||emptyPlainObject(p.params))){continue;}
      const tradingViews: Record<string,string> = {
        'hyperliquid-account':'account', 'hyperliquid-positions': 'positions', 'hyperliquid-open-orders': 'open-orders',
        'hyperliquid-order-history': 'order-history', 'hyperliquid-trade-history': 'trade-history',
      };
      if(saved.version>=8&&tradingViews[id]&&p.contentComponent===`hyperliquid-trading-${tradingViews[id]}`&&(p.params===undefined||emptyPlainObject(p.params))){
        tradingWidgets++;continue;
      }
      if(saved.version>=5&&/^liquidation-[a-z0-9-]+$/i.test(id)&&p.contentComponent==='liquidation-ticker'&&p.params&&typeof p.params==='object'){liquidations++;continue;}
      if(saved.version>=4&&/^ticker-[a-z0-9-]+$/i.test(id)&&p.contentComponent==='trade-ticker'&&p.params&&typeof p.params==='object'){tickers++;continue;}
      if(saved.version>=4&&id==='level-watch'&&p.contentComponent==='level-watch'){watches++;continue;}
      if(saved.version>=5&&/^(?:depth-matrix|order-book)-[a-z0-9-]+$/i.test(id)&&['depth-matrix','order-book'].includes(p.contentComponent??'')&&p.params&&typeof p.params==='object'){
        const settings=orderBookSettings(p.params);if(settings.sources.length<=8){migrateOrderBookPanel(p);depthMatrices++;continue;}
      }
      if(saved.version>=2&&id==='script-editor'&&p.contentComponent==='script-editor'){editors++;continue;}
      return null;
    }
    if(charts+comparisons>PANEL_BUDGET||editors>1||tickers>8||watches>1||depthMatrices>8||liquidations>8||trading>1||tradingWidgets>5||journals>1||soundLabs>1)return null;
    if(!validBorderState(l))return null;
    return l;
  }catch{return null;}
}
