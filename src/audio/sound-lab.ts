import { AudioEngine } from './engine';
import { SoundRules } from './rules';
import { soundPresetStore } from './store';

/** One audio engine and one rule set per terminal application instance. */
export const audioEngine = new AudioEngine(soundPresetStore);
export const soundRules = new SoundRules(soundPresetStore);
