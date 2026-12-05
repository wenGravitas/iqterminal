import {test,expect} from '@playwright/test';

test('flip borders share cell edges at normal and high pixel density',async({page})=>{
 await page.goto('/?fixture=1');
 for(const dpr of [1,2])for(const theme of ['dark','light']){
  const result=await page.evaluate(async({dpr,theme})=>{
   const {FootprintTotalsPane}=await import('../../src/chart/footprint-totals.ts');
   const canvas=document.createElement('canvas');canvas.id='border-alignment';canvas.width=600*dpr;canvas.height=100*dpr;canvas.style.cssText='width:600px;height:100px';document.body.replaceChildren(canvas);
   const pane=new FootprintTotalsPane('visual',()=>true);
   pane.setSettings(['volume','delta'],'btc',false,{enabled:true,target:'delta-cell',lookback:20,minimumStrength:.25,showLivePreview:true});
   const summaries=Array.from({length:24},(_,i)=>{const delta=i<20?20:i%2?-60:40,time=i*60;return{time,revision:1,revisionSource:'direct-accumulator',sourceKey:'test',delta,coverage:'observed',gapBefore:false,ended:true,completionSource:'accepted-execution-time',previewEligible:false,coverageEvidence:{provenance:'direct-feed',fromMs:time*1000,toMs:(time+60)*1000,validated:true,complete:true,confirmedFromMs:0,confirmedToMs:(time+60)*1000,gapCount:0,nonTailGapCount:0,unconfirmedTailFromMs:null}};});
   pane.setAnalysisSummaries(summaries as any);pane.setStats(summaries.slice(-3).map(s=>({time:s.time,delta:s.delta,volume:100})) as any);
   const ctx=canvas.getContext('2d')!;
   const rc:any={dpr,plotWidth:600,plotHeight:100,theme:{background:theme==='dark'?'#090909':'#f6f4ee',axisText:theme==='dark'?'#858585':'#485567',upColor:'#58a65c',downColor:'#ad5858'},dataLayer:{timeToIndex:(time:number)=>time/60-21},timeScale:{barSpacing:90.3,indexToX:(i:number)=>220.25+i*90.3}};
   pane.draw(ctx,rc);pane.highlightOverlay.draw(ctx,rc);return pane.diagnostics().deltaFlip.highlighted;
  },{dpr,theme});
  expect(result).toBe(3);
  await page.locator('#border-alignment').screenshot({path:`/tmp/footprint-border-${theme}-dpr${dpr}.png`});
 }
});
