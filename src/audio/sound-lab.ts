import { AudioEngine } from './engine';
import { SoundRules, type EventRuleId, type RuleTrigger } from './rules';
import { soundPresetStore } from './store';

/** One audio engine and one rule set per terminal application instance. */
export const audioEngine = new AudioEngine(soundPresetStore);
export const soundRules = new SoundRules(soundPresetStore);

export interface MarketAudioEvent extends RuleTrigger {
  ruleId: EventRuleId;
}

/** Stable entry point for future indicators, widgets and alert sources. */
export function publishAudioEvent(event: MarketAudioEvent): boolean {
  return soundRules.trigger(audioEngine, event);
}

export function previewAudioPreset(presetId: string): boolean {
  const preset = soundPresetStore.get(presetId);
  return preset ? audioEngine.previewPreset(preset) : false;
}
