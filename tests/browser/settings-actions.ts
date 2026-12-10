import { expect, type Locator } from '@playwright/test';
/** Exercise the same palette and visual menus a trader uses. */
export async function setSettingColor(field: Locator, color: string) {
  await field.locator('.chart-color-swatch').click();
  const palette=field.locator('.chart-color-palette');
  const custom=palette.locator('details');
  if(!await custom.evaluate(element=>(element as HTMLDetailsElement).open))await custom.locator('summary').click();
  await palette.locator('input[type=text]').fill(color);
  await expect(field).toHaveAttribute('data-value',color);
  await palette.locator('input[type=text]').press('Escape');
}
export async function chooseSetting(field: Locator, choice: string) {
  await field.locator(':scope > button').click();
  await field.locator('.chart-choice-menu').getByRole('button',{name:choice,exact:true}).click();
}
export async function setSettingSlider(field:Locator,stored:number,scale=100) {
  const slider=field.locator('input[type=range]');await slider.evaluate((input,value)=>{(input as HTMLInputElement).value=String(value);input.dispatchEvent(new Event('input',{bubbles:true}));},stored*scale);
}
