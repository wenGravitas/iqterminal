import test from 'node:test';
import assert from 'node:assert/strict';
import {workspace, scenarios} from './workspace.mjs';

for (const [name,n] of Object.entries({light:1,typical:1,heavy:1,four:4,eight:8})) {
  test(name+' restores every chart with its original selection',()=>{
    const initial=workspace(name);
    const selections=Object.values(initial.layout.panels).map(({params},i)=>({
      ...params, indicators:scenarios[name][i].map(id=>({id})),
    }));
    const {layout}=workspace(name,selections);
    const leaves=layout.grid.root.data.flatMap(x=>x.type==='leaf'?[x]:x.data);
    assert.equal(leaves.length,n);
    assert.equal(new Set(leaves.map(x=>x.data.id)).size,n);
    assert.equal(Object.keys(layout.panels).length,n);
    assert.deepEqual(leaves.map(x=>layout.panels[x.data.activeView].params),selections);
    assert.equal(selections[0].interval,'5m');
    assert.ok(selections.every(x=>x.venue==='binance'&&x.market==='perpetual'));
  });
}
