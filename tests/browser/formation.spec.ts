import {test,expect} from '@playwright/test';

test('one assignment stream preserves identity across profile widths and indicator removal',async({page})=>{
 await page.goto('/?fixture=1');
 const result=await page.evaluate(async()=>{
  const {formPage}=await import('../../src/aggregation/projection.ts');
  const {executionFixtureTrades,EXECUTION_FIXTURE_SPEC}=await import('../../tests/fixtures/execution-aggregation.ts');
  const options={source:'binance:perpetual:BTCUSDT',epoch:'a'.repeat(64),tickSize:'0.1',anchorFrom:1000,origin:'canonical',
   granularity:'aggregate-trade',clock:'event',unitsVersion:1,orderVersion:1,spec:EXECUTION_FIXTURE_SPEC} as const;
  const rows=executionFixtureTrades(3000),views=[{rowPrice:'0.1'},{rowPrice:'1',sessionVwap:{anchorFrom:1000}}];
  const first=formPage(options,views,rows.slice(0,2));
  const next=formPage(options,[views[0]!],rows.slice(2),first.checkpoint);
  let refinement='';
  try{formPage(options,[{rowPrice:'0.5'}],[],next.checkpoint);}catch(e){refinement=(e as Error).message;}
  return {ids:first.projected.map(b=>b[0]!.id),initial:first.closed[0]!.id,count:next.checkpoint.formation.sourceTotals.trades,
   same:first.checkpoint.formation.key===next.checkpoint.formation.key,refinement};
 });
 expect(result.ids).toEqual([result.initial,result.initial]);
 expect(result.count).toBe(4);expect(result.same).toBe(true);
 expect(result.refinement).toMatch(/replay/);
});
