import type { SoundPreset } from './preset';

export const EVENT_RULES_STORAGE_KEY = 'basis.sound-lab.rules.v1';

export const EVENT_RULE_IDS = [
  'trade-buy', 'trade-sell', 'trade-large-buy', 'trade-large-sell', 'trade-whale-buy', 'trade-whale-sell',
  'liquidation-long', 'liquidation-short', 'liquidation-burst',
] as const;
export type EventRuleId = typeof EVENT_RULE_IDS[number];

export const EVENT_RULE_LABELS: Record<EventRuleId, string> = {
  'trade-buy': 'Buy tick',
  'trade-sell': 'Sell tick',
  'trade-large-buy': 'Large buy',
  'trade-large-sell': 'Large sell',
  'trade-whale-buy': 'Whale buy',
  'trade-whale-sell': 'Whale sell',
  'liquidation-long': 'Long liquidation',
  'liquidation-short': 'Short liquidation',
  'liquidation-burst': 'Liquidation burst',
};

export interface EventSoundRule {
  enabled: boolean;
  presetId: string;
  gain: number;
  pan: number;
  cooldownMs: number;
}

export interface EventRulesSettings {
  version: 1;
  enabled: boolean;
  rules: Record<EventRuleId, EventSoundRule>;
}

const clamp = (value: unknown, fallback: number, min: number, max: number) =>
  typeof value === 'number' && Number.isFinite(value) ? Math.max(min, Math.min(max, value)) : fallback;

export function defaultEventRules(): EventRulesSettings {
  const rule = (presetId: string, gain: number, pan: number, cooldownMs: number): EventSoundRule =>
    ({ enabled: true, presetId, gain, pan, cooldownMs });
  return {
    version: 1,
    enabled: true,
    rules: {
      'trade-buy': rule('jacktar.buy-tick', .58, .22, 45),
      'trade-sell': rule('jacktar.sell-tick', .58, -.22, 45),
      'trade-large-buy': rule('jacktar.large-buy', .74, .3, 180),
      'trade-large-sell': rule('jacktar.large-sell', .74, -.3, 180),
      'trade-whale-buy': rule('jacktar.whale-buy', .9, .34, 500),
      'trade-whale-sell': rule('jacktar.whale-sell', .9, -.34, 500),
      'liquidation-long': rule('jacktar.liquidation-long', .78, -.16, 120),
      'liquidation-short': rule('jacktar.liquidation-short', .78, .16, 120),
      'liquidation-burst': rule('jacktar.liquidation-burst', .92, 0, 3500),
    },
  };
}

export function eventRules(value: unknown, presets: SoundPreset[]): EventRulesSettings {
  const defaults = defaultEventRules();
  const v = value && typeof value === 'object' ? value as Record<string, unknown> : {};
  const rawRules = v.rules && typeof v.rules === 'object' && !Array.isArray(v.rules) ? v.rules as Record<string, unknown> : {};
  const ids = new Set(presets.map(preset => preset.id));
  const rules = {} as Record<EventRuleId, EventSoundRule>;
  for (const id of EVENT_RULE_IDS) {
    const base = defaults.rules[id];
    const candidate = rawRules[id] && typeof rawRules[id] === 'object' && !Array.isArray(rawRules[id])
      ? rawRules[id] as Record<string, unknown> : {};
    rules[id] = {
      enabled: candidate.enabled === undefined ? base.enabled : candidate.enabled === true,
      presetId: typeof candidate.presetId === 'string' && ids.has(candidate.presetId) ? candidate.presetId : base.presetId,
      gain: clamp(candidate.gain, base.gain, 0, 1.5),
      pan: clamp(candidate.pan, base.pan, -1, 1),
      cooldownMs: Math.round(clamp(candidate.cooldownMs, base.cooldownMs, 0, 60000)),
    };
  }
  return { version: 1, enabled: v.enabled !== false, rules };
}

export interface RulePlayerOptions {
  gain?: number;
  pan?: number;
  category?: 'trade' | 'liquidation' | 'alerts' | 'preview';
  eventId?: string;
  cooldownKey?: string;
  cooldownMs?: number;
  priority?: number;
  pitchVariation?: number;
}

export interface RulePlayer {
  playPreset(presetId: string, options?: RulePlayerOptions): boolean;
}

export interface RuleTrigger {
  ruleId: EventRuleId;
  eventId?: string;
  gainScale?: number;
  panOffset?: number;
  pitchVariation?: number;
  priority?: number;
}

export class SoundRules {
  settings: EventRulesSettings;
  private readonly listeners = new Set<() => void>();
  private readonly storage: Pick<Storage, 'getItem' | 'setItem'> | null;

  constructor(private readonly presets: { list(): SoundPreset[]; get(id: string): SoundPreset | undefined }, storage?: Pick<Storage, 'getItem' | 'setItem'> | null) {
    this.storage = storage === undefined
      ? (typeof localStorage === 'undefined' ? null : localStorage)
      : storage;
    this.settings = defaultEventRules();
    this.load();
  }

  private load() {
    if (!this.storage) return;
    try {
      const raw = this.storage.getItem(EVENT_RULES_STORAGE_KEY);
      if (!raw) return;
      if (raw.length > 65536) throw new Error('Saved rules are too large.');
      this.settings = eventRules(JSON.parse(raw), this.presets.list());
    } catch {
      this.settings = defaultEventRules();
    }
  }

  private persist() {
    try { this.storage?.setItem(EVENT_RULES_STORAGE_KEY, JSON.stringify(this.settings)); } catch { /* Session-only rules remain usable. */ }
    for (const listener of this.listeners) listener();
  }

  subscribe(listener: () => void) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  update(ruleId: EventRuleId, patch: Partial<EventSoundRule>): EventSoundRule {
    const current = this.settings.rules[ruleId];
    const next: EventSoundRule = {
      enabled: patch.enabled === undefined ? current.enabled : patch.enabled === true,
      presetId: typeof patch.presetId === 'string' && this.presets.get(patch.presetId) ? patch.presetId : current.presetId,
      gain: clamp(patch.gain, current.gain, 0, 1.5),
      pan: clamp(patch.pan, current.pan, -1, 1),
      cooldownMs: Math.round(clamp(patch.cooldownMs ?? current.cooldownMs, current.cooldownMs, 0, 60000)),
    };
    this.settings = { ...this.settings, rules: { ...this.settings.rules, [ruleId]: next } };
    this.persist();
    return next;
  }

  setEnabled(enabled: boolean) {
    this.settings = { ...this.settings, enabled };
    this.persist();
  }

  reset() {
    this.settings = defaultEventRules();
    this.persist();
  }

  trigger(player: RulePlayer, trigger: RuleTrigger): boolean {
    if (!this.settings.enabled) return false;
    const rule = this.settings.rules[trigger.ruleId];
    if (!rule.enabled || !this.presets.get(rule.presetId)) return false;
    return player.playPreset(rule.presetId, {
      gain: rule.gain * clamp(trigger.gainScale, 1, 0, 1.5),
      pan: clamp(rule.pan + (trigger.panOffset ?? 0), 0, -1, 1),
      category: trigger.ruleId.startsWith('liquidation') ? 'liquidation' : 'trade',
      eventId: trigger.eventId,
      cooldownKey: trigger.ruleId,
      cooldownMs: rule.cooldownMs,
      priority: trigger.priority ?? (trigger.ruleId.includes('whale') ? 3 : trigger.ruleId.includes('large') ? 2 : 1),
      pitchVariation: trigger.pitchVariation,
    });
  }

  triggerTrade(player: RulePlayer, event: { side: 'buy' | 'sell' | 'unknown'; tierIndex?: number; tierCount?: number; eventId?: string; volumeFrac?: number }): boolean {
    if (event.side === 'unknown') return false;
    const count = Math.max(1, event.tierCount ?? 1);
    const index = Math.max(0, Math.min(count - 1, event.tierIndex ?? 0));
    const band = count <= 1 ? 'large' : index >= count - 1 ? 'whale' : index > 0 ? 'large' : 'tick';
    const ruleId = `trade-${band === 'tick' ? '' : `${band}-`}${event.side}` as EventRuleId;
    const gainScale = .86 + .14 * clamp(event.volumeFrac, .5, 0, 1);
    return this.trigger(player, {
      ruleId,
      eventId: event.eventId,
      gainScale,
      panOffset: (Math.random() - .5) * .08,
      pitchVariation: .012,
    });
  }

  triggerLiquidation(player: RulePlayer, event: { side: 'LONG' | 'SHORT'; eventId?: string }): boolean {
    return this.trigger(player, {
      ruleId: event.side === 'LONG' ? 'liquidation-long' : 'liquidation-short',
      eventId: event.eventId,
      panOffset: (Math.random() - .5) * .06,
      pitchVariation: .01,
    });
  }

  triggerBurst(player: RulePlayer, eventId?: string): boolean {
    return this.trigger(player, { ruleId: 'liquidation-burst', eventId, priority: 4 });
  }
}
