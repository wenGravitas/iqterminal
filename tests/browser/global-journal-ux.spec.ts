import { expect,test } from '@playwright/test';
import { mkdir,writeFile } from 'node:fs/promises';
import { selectTheme } from './footer-actions';
import { seedJournalUx,journalWidth } from './journal-ux-helpers';
test.use({storageState:{cookies:[],origins:[]}});
test('journal sidebar visual inventory and content budget',async({page})=>{
 test.setTimeout(120000); const phase=process.env.IQ_JOURNAL_CAPTURE??'after';
 await page.setViewportSize({width:1600,height:854});const panel=await seedJournalUx(page);
 await mkdir('artifacts/journal-ux-r1',{recursive:true});const measurements=[];
 for(const width of [180,220,280,360,480,760]){
  await journalWidth(page,width);
  const measured=await panel.evaluate(element=>{const feed=element.querySelector('.journal-v2-feed')!,r=element.getBoundingClientRect(),f=feed.getBoundingClientRect();return{width:r.width,height:r.height,scrollWidth:element.scrollWidth,contentHeight:f.height,contentRatio:f.height/r.height,fields:[...element.querySelectorAll('input:not([type=file]),select')].filter(e=>!e.closest('details:not([open])')&&e.getBoundingClientRect().width&&e.getBoundingClientRect().height).length};});measurements.push({requestedWidth:width,...measured});
  await panel.screenshot({path:`artifacts/journal-ux-r1/${phase}-sidebar-${width}.png`});
  if(phase==='after'){expect(measured.scrollWidth).toBeLessThanOrEqual(measured.width+1);expect(measured.contentRatio).toBeGreaterThanOrEqual(.85);expect(measured.fields).toBe(0);
   const summary=panel.locator(width===180?'.journal-v2-calendar>summary':'.journal-v2-search>summary');
   if([180,280,480].includes(width)){await summary.click();const overlay=panel.locator(width===180?'.journal-v2-calendar-body':'.journal-v2-filters');await expect(overlay).toBeVisible();const bounds=await overlay.boundingBox(),root=await panel.boundingBox();expect(bounds!.x).toBeGreaterThanOrEqual(root!.x);expect(bounds!.x+bounds!.width).toBeLessThanOrEqual(root!.x+root!.width+1);await panel.screenshot({path:`artifacts/journal-ux-r1/after-overlay-${width}.png`});await page.keyboard.press('Escape');}
  }
 }
 if(phase==='after'){await selectTheme(page,'dark');await journalWidth(page,280);await panel.screenshot({path:'artifacts/journal-ux-r1/after-dark-280.png'});}
 await writeFile(`artifacts/journal-ux-r1/${phase}-layout.json`,JSON.stringify(measurements,null,2));
 if(phase==='before')return;
});

test('compact controls preserve expansion, drafts, date navigation and entry links',async({page})=>{
 test.setTimeout(90000);
 await page.setViewportSize({width:1600,height:854});const panel=await seedJournalUx(page);await journalWidth(page,280);
 const first=panel.locator('[data-entry-id="journal-ux-0"]');const toggle=first.locator('.journal-v2-entry-toggle');
 await toggle.click();await expect(toggle).toHaveAttribute('aria-expanded','false');await expect(first.locator('.journal-v2-entry-detail')).toBeHidden();
 await panel.locator('.journal-v2-search>summary').click();await panel.getByLabel('Search',{exact:true}).fill('London sweep');
 await expect(panel.locator('.journal-v2-post')).toHaveCount(1);await expect(toggle).toHaveAttribute('aria-expanded','false');
 await page.keyboard.press('Escape');await expect(panel.locator('.journal-v2-search')).not.toHaveAttribute('open','');
 await panel.locator('.journal-v2-search>summary').click();await panel.getByRole('button',{name:'Clear filters',exact:true}).click();
 await expect(panel.locator('.journal-v2-post')).toHaveCount(3);
 await panel.getByRole('button',{name:'Previous day',exact:true}).click();await expect(panel.locator('.journal-v2-post')).toHaveCount(1);
 await panel.getByRole('button',{name:'Today',exact:true}).click();await expect(toggle).toHaveAttribute('aria-expanded','false');
 await page.evaluate(()=> (window as any).__terminal.journal.open({entryId:'journal-ux-0'}));await expect(toggle).toHaveAttribute('aria-expanded','true');
 await page.setViewportSize({width:1600,height:600});await journalWidth(page,180);
 const scrollTop=await panel.locator('.journal-v2-feed').evaluate(element=>{element.scrollTop=120;return element.scrollTop;});expect(scrollTop).toBeGreaterThan(0);await toggle.evaluate(element=>(element as HTMLElement).focus({preventScroll:true}));
 await page.evaluate(async()=>{const repo=(window as any).__terminal.journal.repository;const draft=(await repo.drafts()).find((d:any)=>d.id==='journal-ux-draft');await repo.saveDraft({...draft,updatedAt:Math.max(Date.now(),draft.updatedAt+1),title:'Unfinished session note updated'},[]);});
 await expect(panel.locator('.journal-v2-drafts')).toContainText('Unfinished session note updated');await expect(toggle).toBeFocused();expect(await panel.locator('.journal-v2-feed').evaluate(element=>element.scrollTop)).toBe(scrollTop);
 await first.locator('.journal-v2-entry-menu>summary').click();await first.getByRole('button',{name:'Edit London sweep and reclaim',exact:true}).click();
 const dialog=panel.locator('.journal-v2-dialog');await expect(dialog.getByLabel('Title (optional)')).toHaveValue('London sweep and reclaim');
 await dialog.getByRole('button',{name:'Keep as draft and close',exact:true}).click();
 await expect(panel.locator('.journal-v2-drafts')).toContainText('Unfinished session note');
 await panel.locator('.journal-v2-calendar>summary').click();await expect(panel.getByLabel('Selected journal date',{exact:true})).toBeVisible();
 const selected=panel.locator('.journal-v2-calendar-grid button[aria-pressed=true]');await selected.focus();await page.keyboard.press('ArrowLeft');const previous=await page.locator(':focus').getAttribute('data-date');await page.keyboard.press('Enter');await expect(panel.getByLabel('Selected journal date',{exact:true})).toHaveValue(previous!);await expect(panel.getByLabel('Selected journal date',{exact:true})).toBeHidden();await panel.getByRole('button',{name:'Today',exact:true}).click();
 await page.reload();await page.waitForFunction(()=> (window as any).__terminal?.journal.repository);
 await page.evaluate(()=> (window as any).__terminal.journal.open());await expect(panel.locator('.journal-v2-drafts')).toContainText('Unfinished session note');
});
