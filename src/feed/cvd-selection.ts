import type {CvdRequest,CvdSource} from './cvd';

export type CvdHistoryMode='off'|'all'|'binance:perpetual';
export function cvdHistoryMode(staging:boolean,flag:unknown):CvdHistoryMode{
 if(!staging)return 'off';
 return flag==='1'?'all':flag==='binance:perpetual'?flag:'off';
}

// One owner per subscription keeps aggregate calculations and batch ACKs
// together. Never silently omit a contributor to qualify for the canary.
export function usesTieredCvd(mode:CvdHistoryMode,request:CvdRequest){
 return mode==='all'||mode==='binance:perpetual'&&request.sources.length===1&&
  request.sources[0]===mode&&!request.nativeInstruments?.length;
}
export interface CvdPeer {
 readonly clientCount:number;
 activeCvdSources():Iterable<CvdSource>;
}
