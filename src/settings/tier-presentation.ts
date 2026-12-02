import type { Tier } from '../ticker/model';
import { tradeBubbleTierKey } from '../trade-bubbles/model';
import type { SettingsImpact } from './schema';
interface TierDraft {tiers:Tier[];choice:string}
export function tierDraftImpact(before:unknown,after:unknown):SettingsImpact{
  const previous=before as TierDraft,next=after as TierDraft;
  return previous&&next&&tradeBubbleTierKey(previous.tiers,previous.choice)===tradeBubbleTierKey(next.tiers,next.choice)?'render':'compute';
}
/** Preview only presentation properties; pending thresholds/units stay transactional. */
export function tierDraftPreview(before:unknown,after:unknown):TierDraft{
  const previous=before as TierDraft,next=after as TierDraft,styles=new Map(next.tiers.map(tier=>[tier.id,tier]));
  return {...previous,tiers:previous.tiers.map(tier=>{const style=styles.get(tier.id);return style?{...tier,name:style.name,buyColor:style.buyColor,sellColor:style.sellColor}:{...tier};})};
}
