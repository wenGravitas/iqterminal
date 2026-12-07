import { describe, expect, it } from 'vitest';
import {
  DEFAULT_CONTROLS, MAX_USER_PRESETS, factoryPresets, makePreset, parseImport, renderPresetSamples,
  sanitizeControls, serializedPack, soundDuration,
} from '../src/audio/preset';
import { SoundPresetStore } from '../src/audio/store';
import { EventRulesSettings, SoundRules, defaultEventRules, eventRules } from '../src/audio/rules';
import { liquidationSettings } from '../src/liquidations/settings';

const memory = () => {
  const values = new Map<string, string>();
  return { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => { values.set(key, value); } };
};

describe('Jacktar sound presets', () => {
  it('ship a bounded, unique factory library that generates deterministic samples', () => {
    const presets = factoryPresets();
    expect(presets.length).toBeGreaterThanOrEqual(12);
    expect(new Set(presets.map(preset => preset.id)).size).toBe(presets.length);
    for (const preset of presets) {
      expect(preset.factory).toBe(true);
      expect(preset.controls.randomness).toBe(0);
      const samples = renderPresetSamples(preset, 22050);
      expect(samples).toBeInstanceOf(Float32Array);
      expect(samples.length).toBeGreaterThan(100);
      expect(samples.every(Number.isFinite)).toBe(true);
      expect(Math.max(...samples)).toBeGreaterThan(0);
      expect(Math.min(...samples)).toBeLessThan(0);
    }
  });

  it('clamps every imported control and keeps total duration within four seconds', () => {
    const controls = sanitizeControls({ pitch: -100, pitchSweep: 99_999, attack: 5, sustain: 50, release: 9, delay: 2, waveform: 99, volume: 3 });
    expect(controls.pitch).toBe(20);
    expect(controls.pitchSweep).toBe(3000);
    expect(controls.attack).toBeLessThanOrEqual(2);
    expect(controls.sustain).toBeLessThanOrEqual(3);
    expect(controls.release).toBeGreaterThanOrEqual(.01);
    expect(controls.waveform).toBe(5);
    expect(controls.volume).toBe(1);
    expect(soundDuration(controls)).toBeLessThanOrEqual(4);
  });

  it('round-trips a sound pack and rejects factory or malformed imports', () => {
    const store = new SoundPresetStore(memory());
    const preset = store.create({ name: 'Lab Tone', gain: .6, controls: { ...DEFAULT_CONTROLS, pitch: 440 } });
    const pack = serializedPack('Test pack', [preset]);
    expect(parseImport(pack).kind).toBe('pack');
    const imported = new SoundPresetStore(memory());
    expect(imported.import(pack)).toMatchObject({ added: 1, kind: 'pack', name: 'Test pack' });
    expect(imported.list().some(item => item.id === preset.id)).toBe(true);
    expect(() => parseImport('{')).toThrow(/valid JSON/);
    expect(() => parseImport(JSON.stringify(factoryPresets()[0]))).toThrow(/Factory presets are read-only/);
    expect(() => parseImport(JSON.stringify({ ...preset, controls: { ...preset.controls }, id: 'x' }))).toThrow(/Preset ID/);
  });

  it('enforces custom preset count and keeps factory presets immutable', () => {
    const store = new SoundPresetStore(memory());
    for (let index = 0; index < MAX_USER_PRESETS; index++) store.create({ name: `Tone ${index}`, controls: DEFAULT_CONTROLS });
    expect(() => store.create({ name: 'Overflow', controls: DEFAULT_CONTROLS })).toThrow(/Maximum/);
    const factory = store.list().find(preset => preset.factory)!;
    expect(() => store.save(factory)).toThrow(/read-only|immutable/);
    store.remove(store.list().filter(preset => !preset.factory)[0]!.id);
    expect(() => store.remove(factory.id)).toThrow(/Only custom/);
    const copy = store.duplicate(factory);
    expect(copy.factory).toBe(false);
    expect(copy.id).not.toBe(factory.id);
  });

  it('validates and bounds event rules, including size-band selection', () => {
    const presets = factoryPresets();
    const defaults = defaultEventRules();
    const sanitized = eventRules({ enabled: true, rules: {
      'trade-buy': { enabled: false, presetId: 'missing', gain: 99, pan: -9, cooldownMs: -4 },
    } }, presets);
    expect(sanitized.rules['trade-buy']).toMatchObject({ enabled: false, presetId: defaults.rules['trade-buy'].presetId, gain: 1.5, pan: -1, cooldownMs: 0 });

    const store = new SoundPresetStore(memory());
    const rules = new SoundRules(store, memory());
    const played: Array<{ id: string; options: { pan?: number; gain?: number } }> = [];
    const player = { playPreset: (id: string, options: { pan?: number; gain?: number } = {}) => { played.push({ id, options }); return true; } };
    expect(rules.triggerTrade(player, { side: 'buy', tierIndex: 0, tierCount: 3, eventId: 'a' })).toBe(true);
    expect(rules.triggerTrade(player, { side: 'sell', tierIndex: 2, tierCount: 3, eventId: 'b' })).toBe(true);
    expect(played.map(item => item.id)).toEqual(['jacktar.buy-tick', 'jacktar.whale-sell']);
    expect(played[0]!.options.pan!).toBeGreaterThan(0);
    expect(played[1]!.options.pan!).toBeLessThan(0);
    rules.setEnabled(false);
    expect(rules.triggerTrade(player, { side: 'buy', eventId: 'c' })).toBe(false);
  });

  it('persists custom presets, event rules and the jacktar burst sound across reloads', () => {
    const storage = memory();
    const first = new SoundPresetStore(storage);
    const preset = first.create({ name: 'Reload tone', controls: { ...DEFAULT_CONTROLS, pitch: 330 } });
    const rules = new SoundRules(first, storage);
    rules.update('trade-buy', { presetId: preset.id, gain: .44, pan: .5, cooldownMs: 12 });
    const second = new SoundPresetStore(storage);
    const reloaded = new SoundRules(second, storage);
    expect(second.get(preset.id)?.name).toBe('Reload tone');
    expect(reloaded.settings.rules['trade-buy']).toMatchObject({ presetId: preset.id, gain: .44, pan: .5, cooldownMs: 12 });
    expect(liquidationSettings({ burst: { sound: 'jacktar' } }).burst.sound).toBe('jacktar');
  });

  it('rejects unknown synthesizers while accepting the documented schema', () => {
    const preset = makePreset({ name: 'Schema check', controls: DEFAULT_CONTROLS }, false);
    expect(() => parseImport(JSON.stringify({ ...preset, synth: 'other' }))).toThrow(/synthesizer/);
    const settings: EventRulesSettings = defaultEventRules();
    expect(settings.version).toBe(1);
  });
});
