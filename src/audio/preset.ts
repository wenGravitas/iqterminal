import { ZZFX_SAMPLE_RATE, buildZzfxSamples, type ZzfxParameters } from '../vendor/zzfx';

export const SOUND_PRESET_VERSION = 1;
export const SOUND_PACK_KIND = 'jacktar-sound-pack';
export const MAX_USER_PRESETS = 64;
export const MAX_IMPORT_BYTES = 512 * 1024;
export const MAX_PACK_PRESETS = 64;

export const WAVEFORMS = [
  { value: 0, label: 'Sine' },
  { value: 1, label: 'Triangle' },
  { value: 2, label: 'Saw' },
  { value: 3, label: 'Tangent' },
  { value: 4, label: 'Noise' },
  { value: 5, label: 'Square / pulse' },
] as const;
export type Waveform = 0 | 1 | 2 | 3 | 4 | 5;

export interface SynthControls {
  waveform: Waveform;
  pitch: number;
  pitchSweep: number;
  attack: number;
  sustain: number;
  release: number;
  volume: number;
  randomness: number;
  shapeCurve: number;
  deltaSlide: number;
  pitchJump: number;
  pitchJumpTime: number;
  repeatTime: number;
  noise: number;
  modulation: number;
  bitCrush: number;
  delay: number;
  sustainVolume: number;
  decay: number;
  tremolo: number;
  filter: number;
}

export interface SoundPreset {
  version: 1;
  id: string;
  name: string;
  schemaVersion: 1;
  synth: 'zzfx';
  description?: string;
  gain: number;
  factory: boolean;
  controls: SynthControls;
}

export interface SoundPack {
  version: 1;
  kind: typeof SOUND_PACK_KIND;
  name: string;
  exportedAt: number;
  presets: SoundPreset[];
}

export const DEFAULT_CONTROLS: SynthControls = Object.freeze({
  waveform: 0,
  pitch: 880,
  pitchSweep: 0,
  attack: .004,
  sustain: .12,
  release: .18,
  volume: .5,
  randomness: 0,
  shapeCurve: 1,
  deltaSlide: 0,
  pitchJump: 0,
  pitchJumpTime: 0,
  repeatTime: 0,
  noise: 0,
  modulation: 0,
  bitCrush: 0,
  delay: 0,
  sustainVolume: 1,
  decay: 0,
  tremolo: 0,
  filter: 0,
});

const copyControls = (controls: SynthControls): SynthControls => ({ ...controls });

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));

export function soundDuration(controls: Pick<SynthControls, 'attack' | 'decay' | 'sustain' | 'release' | 'delay'>): number {
  return Math.max(0, controls.attack + controls.decay + controls.sustain + controls.release + (controls.delay ?? 0));
}

export interface PresetInput {
  id?: string;
  name: string;
  description?: string;
  gain?: number;
  factory?: boolean;
  controls: Partial<SynthControls>;
}

function number(value: unknown, fallback: number, min: number, max: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? clamp(value, min, max) : fallback;
}

export function sanitizeControls(value: unknown): SynthControls {
  const v = value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
  const controls: SynthControls = {
    waveform: Math.round(number(v.waveform, DEFAULT_CONTROLS.waveform, 0, 5)) as Waveform,
    pitch: number(v.pitch, DEFAULT_CONTROLS.pitch, 20, 4000),
    pitchSweep: number(v.pitchSweep, DEFAULT_CONTROLS.pitchSweep, -3000, 3000),
    attack: number(v.attack, DEFAULT_CONTROLS.attack, 0, 2),
    sustain: number(v.sustain, DEFAULT_CONTROLS.sustain, .01, 3),
    release: number(v.release, DEFAULT_CONTROLS.release, .01, 3),
    volume: number(v.volume, DEFAULT_CONTROLS.volume, 0, 1),
    randomness: number(v.randomness, DEFAULT_CONTROLS.randomness, 0, 1),
    shapeCurve: number(v.shapeCurve, DEFAULT_CONTROLS.shapeCurve, .1, 3),
    deltaSlide: number(v.deltaSlide, DEFAULT_CONTROLS.deltaSlide, -2, 2),
    pitchJump: number(v.pitchJump, DEFAULT_CONTROLS.pitchJump, -3000, 3000),
    pitchJumpTime: number(v.pitchJumpTime, DEFAULT_CONTROLS.pitchJumpTime, 0, 2),
    repeatTime: number(v.repeatTime, DEFAULT_CONTROLS.repeatTime, 0, 2),
    noise: number(v.noise, DEFAULT_CONTROLS.noise, 0, 1),
    modulation: number(v.modulation, DEFAULT_CONTROLS.modulation, 0, 200),
    bitCrush: number(v.bitCrush, DEFAULT_CONTROLS.bitCrush, 0, 1),
    delay: number(v.delay, DEFAULT_CONTROLS.delay, 0, 2),
    sustainVolume: number(v.sustainVolume, DEFAULT_CONTROLS.sustainVolume, 0, 1),
    decay: number(v.decay, DEFAULT_CONTROLS.decay, 0, 2),
    tremolo: number(v.tremolo, DEFAULT_CONTROLS.tremolo, 0, 1),
    filter: number(v.filter, DEFAULT_CONTROLS.filter, -20, 20),
  };
  if (soundDuration(controls) > 4) {
    controls.attack = Math.min(controls.attack, 1.9);
    controls.decay = Math.min(controls.decay, 1.9);
    controls.release = Math.max(.01, 4 - controls.attack - controls.decay - controls.sustain - controls.delay);
  }
  if (soundDuration(controls) > 4) controls.sustain = Math.max(.01, 4 - controls.attack - controls.decay - controls.release - controls.delay);
  if (soundDuration(controls) > 4) controls.attack = Math.max(0, Math.min(controls.attack, 4 - controls.decay - controls.sustain - controls.release - controls.delay));
  return controls;
}

export function presetId(value: string): string {
  const id = value.trim();
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{2,63}$/.test(id)) throw new Error('Preset ID must be 3–64 letters, numbers, dots, dashes or underscores.');
  return id;
}

export function presetName(value: string): string {
  const name = value.trim().replace(/\s+/g, ' ');
  if (!name || name.length > 64 || /[\u0000-\u001f\u007f]/.test(name)) throw new Error('Preset name must be 1–64 printable characters.');
  return name;
}

export function makePreset(input: PresetInput, factory = false): SoundPreset {
  const controls = sanitizeControls(input.controls);
  const description = typeof input.description === 'string' ? input.description.trim().slice(0, 240) : undefined;
  return {
    version: SOUND_PRESET_VERSION,
    id: input.id ?? `preset-${crypto.randomUUID()}`,
    name: presetName(input.name),
    schemaVersion: 1,
    synth: 'zzfx',
    ...(description ? { description } : {}),
    gain: number(input.gain, .7, 0, 1.5),
    factory: input.factory === true || factory,
    controls: copyControls(controls),
  };
}

export function clonePreset(preset: SoundPreset, patch: Partial<Pick<SoundPreset, 'id' | 'name' | 'description' | 'gain' | 'factory'>> = {}): SoundPreset {
  return {
    ...structuredClone(preset),
    ...patch,
    factory: patch.factory ?? false,
    controls: copyControls(preset.controls),
  };
}

export function validatePreset(value: unknown, options: { allowFactory?: boolean; requireId?: boolean } = {}): SoundPreset {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Preset must be a JSON object.');
  const v = value as Record<string, unknown>;
  if (v.version !== 1 || v.schemaVersion !== 1) throw new Error('Unsupported preset version.');
  if (v.synth !== 'zzfx') throw new Error('Unsupported synthesizer.');
  if (typeof v.name !== 'string') throw new Error('Preset name is required.');
  if (typeof v.id !== 'string') throw new Error('Preset ID is required.');
  if (options.requireId !== false) presetId(v.id);
  if (!v.controls || typeof v.controls !== 'object' || Array.isArray(v.controls)) throw new Error('Preset controls are required.');
  const factory = v.factory === true;
  if (factory && options.allowFactory === false) throw new Error('Factory presets are read-only. Duplicate it first.');
  return makePreset({
    id: v.id,
    name: v.name,
    description: typeof v.description === 'string' ? v.description : undefined,
    gain: v.gain as number,
    factory,
    controls: v.controls as Partial<SynthControls>,
  }, factory);
}

export function parseImport(text: string): { kind: 'preset'; preset: SoundPreset } | { kind: 'pack'; pack: SoundPack } {
  if (typeof text !== 'string' || text.length > MAX_IMPORT_BYTES) throw new Error('Import is too large.');
  let value: unknown;
  try { value = JSON.parse(text); } catch { throw new Error('Import is not valid JSON.'); }
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Import must be a preset or sound pack.');
  const object = value as Record<string, unknown>;
  if (object.kind === SOUND_PACK_KIND) {
    const name = typeof object.name === 'string' ? object.name.trim().slice(0, 64) : 'Imported sound pack';
    if (!Array.isArray(object.presets) || !object.presets.length || object.presets.length > MAX_PACK_PRESETS) throw new Error(`Sound pack must contain 1–${MAX_PACK_PRESETS} presets.`);
    const ids = new Set<string>();
    const presets = object.presets.map(item => {
      const preset = validatePreset(item, { allowFactory: false });
      if (ids.has(preset.id)) throw new Error('Sound pack preset IDs must be unique.');
      ids.add(preset.id);
      return { ...preset, factory: false };
    });
    return { kind: 'pack', pack: { version: 1, kind: SOUND_PACK_KIND, name: name || 'Imported sound pack', exportedAt: Date.now(), presets } };
  }
  return { kind: 'preset', preset: validatePreset(value, { allowFactory: false }) };
}

export function serializedPreset(preset: SoundPreset): string {
  return JSON.stringify(validatePreset(preset, { allowFactory: true, requireId: false }), null, 2);
}

export function serializedPack(name: string, presets: SoundPreset[]): string {
  const pack: SoundPack = {
    version: 1,
    kind: SOUND_PACK_KIND,
    name: name.trim().slice(0, 64) || 'Jacktar sound pack',
    exportedAt: Date.now(),
    presets: presets.map(preset => ({ ...validatePreset(preset, { allowFactory: true, requireId: false }), factory: false })),
  };
  return JSON.stringify(pack, null, 2);
}

export function toZzfxParameters(preset: SoundPreset, sampleRate = ZZFX_SAMPLE_RATE): ZzfxParameters {
  const c = preset.controls;
  const duration = Math.max(.01, soundDuration(c));
  return {
    volume: c.volume,
    randomness: c.randomness,
    frequency: c.pitch,
    attack: c.attack,
    sustain: c.sustain,
    release: c.release,
    shape: c.waveform,
    shapeCurve: c.shapeCurve,
    slide: c.pitchSweep / (500 * duration),
    deltaSlide: c.deltaSlide,
    pitchJump: c.pitchJump,
    pitchJumpTime: c.pitchJumpTime,
    repeatTime: c.repeatTime,
    noise: c.noise,
    modulation: c.modulation,
    bitCrush: c.bitCrush,
    delay: c.delay,
    sustainVolume: c.sustainVolume,
    decay: c.decay,
    tremolo: c.tremolo,
    filter: c.filter,
  };
}

type Factory = [id: string, name: string, description: string, gain: number, controls: Partial<SynthControls>];

const factorySpecs: Factory[] = [
  ['jacktar.buy-tick', 'Buy Tick', 'Soft high-pitched aggressive-buy acknowledgement.', .62, {
    waveform: 0, pitch: 1568, pitchSweep: -160, attack: .001, sustain: .018, release: .05, volume: .42, shapeCurve: .8,
  }],
  ['jacktar.sell-tick', 'Sell Tick', 'Soft low-pitched aggressive-sell acknowledgement.', .62, {
    waveform: 0, pitch: 880, pitchSweep: -110, attack: .001, sustain: .02, release: .055, volume: .42, shapeCurve: .8,
  }],
  ['jacktar.large-buy', 'Large Buy', 'Rising electronic chime for a large buy.', .72, {
    waveform: 1, pitch: 523, pitchSweep: 720, attack: .006, sustain: .16, release: .2, volume: .5, shapeCurve: 1.25, modulation: 4, filter: 6,
  }],
  ['jacktar.large-sell', 'Large Sell', 'Falling electronic chime for a large sell.', .72, {
    waveform: 1, pitch: 1046, pitchSweep: -640, attack: .006, sustain: .16, release: .2, volume: .5, shapeCurve: 1.25, modulation: 4, filter: 6,
  }],
  ['jacktar.whale-buy', 'Whale Buy', 'Strong rising resonant tone for exceptional buy pressure.', .86, {
    waveform: 1, pitch: 196, pitchSweep: 420, attack: .012, sustain: .32, release: .32, volume: .58, shapeCurve: 1.55, modulation: 7, filter: 9, tremolo: .12, repeatTime: .12,
  }],
  ['jacktar.whale-sell', 'Whale Sell', 'Strong falling resonant tone for exceptional sell pressure.', .86, {
    waveform: 1, pitch: 392, pitchSweep: -360, attack: .012, sustain: .32, release: .32, volume: .58, shapeCurve: 1.55, modulation: 7, filter: 9, tremolo: .12, repeatTime: .12,
  }],
  ['jacktar.liquidation-long', 'Liquidation Long', 'Heavy falling tone for a reported long liquidation.', .82, {
    waveform: 2, pitch: 260, pitchSweep: -280, attack: .004, sustain: .22, release: .28, volume: .52, shapeCurve: 1.35, modulation: 3, filter: 4, bitCrush: .15,
  }],
  ['jacktar.liquidation-short', 'Liquidation Short', 'Sharp rising tone for a reported short liquidation.', .82, {
    waveform: 2, pitch: 330, pitchSweep: 360, attack: .004, sustain: .2, release: .26, volume: .52, shapeCurve: 1.35, modulation: 3, filter: 4, bitCrush: .15,
  }],
  ['jacktar.liquidation-burst', 'Liquidation Burst', 'Urgent repeated pulse for clustered reported liquidations.', .9, {
    waveform: 5, pitch: 180, pitchSweep: -40, attack: .002, sustain: .16, release: .18, volume: .48, shapeCurve: .45, repeatTime: .16, tremolo: .7, filter: 5,
  }],
  ['jacktar.alert-bell', 'Alert Bell', 'Clean bell for general alerts and price triggers.', .58, {
    waveform: 0, pitch: 1046, pitchSweep: -40, attack: .003, sustain: .2, release: .5, volume: .48, shapeCurve: .9, modulation: 3,
  }],
  ['jacktar.alert-chime', 'Alert Chime', 'Two-step bright chime for passive alerts.', .58, {
    waveform: 0, pitch: 784, pitchJump: 392, pitchJumpTime: .12, attack: .003, sustain: .24, release: .3, volume: .46, modulation: 2,
  }],
  ['jacktar.alert-alarm', 'Alert Alarm', 'Repeating attention tone for critical alerts.', .64, {
    waveform: 3, pitch: 660, attack: .002, sustain: .28, release: .2, volume: .4, repeatTime: .22, tremolo: .85, filter: 3,
  }],
  ['jacktar.order-fill', 'Order Fill', 'Crisp confirmation tick for a completed order.', .58, {
    waveform: 0, pitch: 1760, pitchSweep: 240, attack: .001, sustain: .03, release: .09, volume: .38, modulation: 1,
  }],
  ['jacktar.warning', 'Warning', 'Low double pulse for risk and connection warnings.', .68, {
    waveform: 1, pitch: 220, attack: .004, sustain: .12, release: .16, volume: .46, repeatTime: .2, tremolo: .5, shapeCurve: 1.2, filter: 2,
  }],
];

export function factoryPresets(): SoundPreset[] {
  return factorySpecs.map(([id, name, description, gain, controls]) => makePreset({
    id, name, description, gain, factory: true, controls: { ...DEFAULT_CONTROLS, ...controls },
  }, true));
}

export const LEGACY_SOUND_PRESETS = {
  bell: 'jacktar.alert-bell',
  chime: 'jacktar.alert-chime',
  alarm: 'jacktar.alert-alarm',
} as const;

export function renderPresetSamples(preset: SoundPreset, sampleRate = ZZFX_SAMPLE_RATE): Float32Array {
  const friendly = sanitizeControls(preset.controls);
  return buildZzfxSamples(toZzfxParameters({ ...preset, controls: friendly }, sampleRate), sampleRate);
}
