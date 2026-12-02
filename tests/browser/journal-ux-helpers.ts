import { expect, type Page } from '@playwright/test';
export async function seedJournalUx(page: Page) {
  await page.goto('/?fixture=1&fixtureTime=now');
  await page.waitForFunction(() => (window as any).__terminal?.journal.repository);
  await page.evaluate(async () => {
    const repository = (window as any).__terminal.journal.repository;
    const canvas = document.createElement('canvas'); canvas.width = 640; canvas.height = 320;
    const ctx = canvas.getContext('2d')!; ctx.fillStyle = '#111111'; ctx.fillRect(0, 0, 640, 320); ctx.strokeStyle = '#343434';
    for (let y=40;y<320;y+=40) { ctx.beginPath();ctx.moveTo(0,y);ctx.lineTo(640,y);ctx.stroke(); }
    ctx.strokeStyle='#92c5cc';ctx.lineWidth=3;ctx.beginPath();[[20,240],[100,210],[160,235],[240,120],[310,160],[390,80],[480,120],[620,55]].forEach(([x,y],i)=>i?ctx.lineTo(x,y):ctx.moveTo(x,y));ctx.stroke();
    ctx.fillStyle='#c7c7c7';ctx.font='14px monospace';ctx.fillText('Session sketch · explicit fixture',20,28);
    const blob = await new Promise<Blob>(resolve => canvas.toBlob(value => resolve(value!), 'image/png'));
    const sha256 = [...new Uint8Array(await crypto.subtle.digest('SHA-256', await blob.arrayBuffer()))].map(v=>v.toString(16).padStart(2,'0')).join('');
    const asset = { id:'journal-ux-image',blob,sha256,bytes:blob.size,mime:'image/png' };
    const now=Date.now();
    for (const [index,title,body,kind,tags,offset] of [
      [0,'London sweep and reclaim','## Execution notes\nWaited for the reclaim instead of chasing the first move.\n\n- Kept risk fixed\n- Took partials into resistance\n\n![Session sketch](attachment:journal-ux-attachment)\n\n**Next time:** let the retest form before entering.','review',['session','risk'],0],
      [1,'Levels for the next session','The prior value area is the first decision point. Accept the level only after confirmation.','setup',['levels'],3600000],
      [2,'Keep the process repeatable','A short note is enough when the plan is clear. No need to add another trade.','note',['process'],7200000],
      [3,'Yesterday’s review','Patient entries made the difference.','review',['session'],86400000],
    ] as const) {
      const attachments = index===0 ? [{ id:'journal-ux-attachment',kind:'image',assetId:asset.id,alt:'Session sketch',caption:'A saved journal image' }] : [];
      const fields={entryAt:now-offset,title,bodyMarkdown:body,kind,tags:[...tags],attachments,relatedEntryIds:[]};
      await repository.saveEntry({version:2,id:`journal-ux-${index}`,createdAt:now,updatedAt:now,...fields,revisions:[{at:now,kind:'original',entryAt:fields.entryAt,title,bodyMarkdown:body,entryKind:kind,tags:[...tags],attachments,relatedEntryIds:[]}]},index===0?[asset]:[]);
    }
    await repository.saveDraft({version:2,id:'journal-ux-draft',entryAt:now,createdAt:now,updatedAt:now,title:'Unfinished session note',bodyMarkdown:'Keep this draft recoverable.',kind:'note',tags:[],attachments:[],relatedEntryIds:[]},[]);
    (window as any).__terminal.journal.open();
  });
  const panel = page.locator('.global-journal-panel'); await expect(panel).toBeVisible(); await expect(panel.locator('.journal-v2-post')).toHaveCount(3); return panel;
}
export async function journalWidth(page: Page,width: number) {
  await page.evaluate(async width=>{const panel=(window as any).__terminal.dock.getPanel('global-journal');await new Promise(requestAnimationFrame);panel.group.api.setSize({width:width+4});},width);
  // Native Dockview allocates four pixels to the outer dock frame.
  await expect.poll(async()=>Math.abs(Math.round((await page.locator('.global-journal-panel').boundingBox())!.width)-width)).toBeLessThanOrEqual(1);
}
