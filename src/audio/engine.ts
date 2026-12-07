import { LEGACY_SOUND_PRESETS, renderPresetSamples, type SoundPreset } from './preset';
import type { SoundPresetStore } from './store';
import type { RulePlayer, RulePlayerOptions } from './rules';

export const AUDIO_SETTINGS_KEY = 'basis.sound-lab.audio.v1';
export const AUDIO_MAX_VOICES = 24;
export const AUDIO_QUEUE_LIMIT = 32;

export type AudioCategory = 'trade' | 'liquidation' | 'alerts' | 'preview';

export interface AudioSettings {
  version: 1;
  muted: boolean;
  volume: number;
  categories: Record<AudioCategory, number>;
  maxVoices: number;
}

interface Voice {
  source: AudioBufferSourceNode;
  gain: GainNode;
  panner: StereoPannerNode | null;
  category: AudioCategory;
  priority: number;
  startedAt: number;
}

interface QueuedSound {
  preset: SoundPreset;
  options: RulePlayerOptions;
  createdAt: number;
  gain?: number;
}

interface CachedBuffer {
  buffer: AudioBuffer;
  bytes: number;
  usedAt: number;
}

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));

function defaultSettings(): AudioSettings {
  return {
    version: 1,
    muted: false,
    volume: .75,
    categories: { trade: .9, liquidation: .95, alerts: .85, preview: .8 },
    maxVoices: 16,
  };
}

function controlsFingerprint(controls: SoundPreset['controls']): string {
  return Object.values(controls).map(value => typeof value === 'number' ? Math.round(value * 10000) : value).join(',');
}

export class AudioEngine implements RulePlayer {
  readonly settings: AudioSettings;
  readonly presets: SoundPresetStore;
  private context?: AudioContext;
  private master?: GainNode;
  private compressor?: DynamicsCompressorNode;
  private outputHeadroom?: GainNode;
  private categories?: Record<AudioCategory, GainNode>;
  private voices: Voice[] = [];
  private buffers = new Map<string, CachedBuffer>();
  private queued: QueuedSound[] = [];
  private recent = new Map<string, number>();
  private cooldowns = new Map<string, number>();
  private listeners = new Set<() => void>();
  private abort = new AbortController();
  private attached = false;
  private disposed = false;
  private unavailable = false;
  private lastError = '';

  constructor(presets: SoundPresetStore, storage: Pick<Storage, 'getItem' | 'setItem'> | null = typeof localStorage === 'undefined' ? null : localStorage) {
    this.presets = presets;
    this.settings = { ...defaultSettings() };
    try {
      const raw = storage?.getItem(AUDIO_SETTINGS_KEY) ?? storage?.getItem('basis.notifications.v1');
      if (raw) {
        const value = JSON.parse(raw) as Partial<AudioSettings>;
        if (value?.version === 1) {
          this.settings.muted = value.muted === true;
          this.settings.volume = typeof value.volume === 'number' && Number.isFinite(value.volume) ? clamp(value.volume, 0, 1) : this.settings.volume;
          const categories = value.categories && typeof value.categories === 'object' ? value.categories : {};
          for (const category of ['trade', 'liquidation', 'alerts', 'preview'] as const) {
            const gain = (categories as Record<string, unknown>)[category];
            this.settings.categories[category] = typeof gain === 'number' && Number.isFinite(gain) ? clamp(gain, 0, 1) : this.settings.categories[category];
          }
          this.settings.maxVoices = typeof value.maxVoices === 'number' && Number.isFinite(value.maxVoices) ? Math.round(clamp(value.maxVoices, 4, AUDIO_MAX_VOICES)) : this.settings.maxVoices;
        }
      }
    } catch {
      this.lastError = 'Saved Jacktar mixer settings could not be loaded.';
    }
  }

  get audioContext(): AudioContext | undefined {
    return this.context;
  }

  get state(): AudioContextState | 'unavailable' {
    if (this.unavailable) return 'unavailable';
    return this.context?.state ?? 'suspended';
  }

  get error(): string {
    return this.lastError;
  }

  subscribe(listener: () => void) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private notify() {
    for (const listener of this.listeners) listener();
  }

  private persist() {
    try { localStorage.setItem(AUDIO_SETTINGS_KEY, JSON.stringify(this.settings)); } catch { /* session-only mixer */ }
    this.notify();
  }

  saveSettings() {
    this.applyMixer();
    this.persist();
  }

  setMuted(muted: boolean) {
    this.settings.muted = muted;
    this.applyMixer();
    this.persist();
  }

  setVolume(volume: number) {
    this.settings.volume = clamp(Number.isFinite(volume) ? volume : this.settings.volume, 0, 1);
    this.applyMixer();
    this.persist();
  }

  setCategoryGain(category: AudioCategory, gain: number) {
    this.settings.categories[category] = clamp(Number.isFinite(gain) ? gain : this.settings.categories[category], 0, 1);
    this.applyMixer();
    this.persist();
  }

  setMaxVoices(value: number) {
    this.settings.maxVoices = Math.round(clamp(Number.isFinite(value) ? value : this.settings.maxVoices, 4, AUDIO_MAX_VOICES));
    this.persist();
  }

  private applyMixer() {
    if (!this.context) return;
    const now = this.context.currentTime;
    const target = this.settings.muted ? 0 : this.settings.volume;
    if (this.master) {
      this.master.gain.cancelScheduledValues(now);
      this.master.gain.setTargetAtTime(target, now, .012);
    }
    if (this.categories) {
      for (const category of ['trade', 'liquidation', 'alerts', 'preview'] as const) {
        this.categories[category].gain.setTargetAtTime(this.settings.categories[category], now, .012);
      }
    }
  }

  private ensureGraph(): boolean {
    if (this.disposed) return false;
    if (this.unavailable) return false;
    if (this.context) return true;
    try {
      const Context = globalThis.AudioContext;
      if (!Context) return false;
      this.context = new Context({ latencyHint: 'interactive' });
      this.master = this.context.createGain();
      this.compressor = this.context.createDynamicsCompressor();
      this.compressor.threshold.value = -8;
      this.compressor.knee.value = 8;
      this.compressor.ratio.value = 12;
      this.compressor.attack.value = .003;
      this.compressor.release.value = .16;
      const categories = {} as Record<AudioCategory, GainNode>;
      for (const category of ['trade', 'liquidation', 'alerts', 'preview'] as const) {
        const gain = this.context.createGain();
        gain.gain.value = this.settings.categories[category];
        gain.connect(this.master);
        categories[category] = gain;
      }
      this.categories = categories;
      this.outputHeadroom = this.context.createGain();
      this.outputHeadroom.gain.value = .82;
      this.master.connect(this.compressor);
      this.compressor.connect(this.outputHeadroom);
      this.outputHeadroom.connect(this.context.destination);
      this.master.gain.value = this.settings.muted ? 0 : this.settings.volume;
      this.context.onstatechange = () => this.notify();
      this.attachRecovery();
      return true;
    } catch (error) {
      this.unavailable = true;
      this.lastError = error instanceof Error ? error.message : String(error);
      this.notify();
      return false;
    }
  }

  private attachRecovery() {
    if (this.attached || typeof window === 'undefined') return;
    this.attached = true;
    const resume = () => {
      if (this.disposed || !this.context) return;
      if (this.context.state === 'suspended' && this.settings.volume > 0 && !this.settings.muted) void this.context.resume().then(() => this.flushQueue()).catch(() => {});
    };
    window.addEventListener('pointerdown', resume, { capture: true, passive: true, signal: this.abort.signal });
    window.addEventListener('keydown', resume, { capture: true, passive: true, signal: this.abort.signal });
    document.addEventListener('visibilitychange', () => { if (!document.hidden) resume(); }, { signal: this.abort.signal });
  }

  async enable(): Promise<boolean> {
    if (this.disposed) return false;
    if (!this.ensureGraph() || !this.context) {
      this.lastError ||= 'Audio is unavailable in this browser.';
      return false;
    }
    try {
      if (this.context.state === 'suspended') await this.context.resume();
      if (this.context.state !== 'running') return false;
      this.lastError = '';
      this.flushQueue();
      this.notify();
      return true;
    } catch (error) {
      this.lastError = error instanceof Error ? error.message : String(error);
      this.notify();
      return false;
    }
  }

  async suspend(): Promise<void> {
    try { await this.context?.suspend(); } catch { /* already suspended or closed */ }
    this.notify();
  }

  isEnabled(): boolean {
    return !!this.context && this.context.state === 'running' && !this.settings.muted && this.settings.volume > 0;
  }

  playLegacy(sound: keyof typeof LEGACY_SOUND_PRESETS, volume: number): boolean {
    return this.playPreset(LEGACY_SOUND_PRESETS[sound], {
      gain: clamp(volume, 0, 1) * .95,
      category: 'alerts',
      priority: 2,
      pitchVariation: .004,
    });
  }

  previewPreset(preset: SoundPreset): boolean {
    void this.enable();
    return this.playPreset(preset, { category: 'preview', gain: preset.gain, priority: 4 });
  }

  playPreset(presetOrId: SoundPreset | string, options: RulePlayerOptions = {}): boolean {
    const preset = typeof presetOrId === 'string' ? this.presets.get(presetOrId) : presetOrId;
    if (!preset) return false;
    if (this.disposed) return false;
    const category = options.category ?? 'trade';
    if (!this.isEnabled()) {
      if (this.context) this.queue(preset, options);
      return false;
    }
    const preview = category === 'preview';
    const now = performance.now();
    if (!preview && options.eventId) {
      const key = `${category}:${options.eventId}`;
      const previous = this.recent.get(key);
      if (previous !== undefined && now - previous < 5000) return false;
      this.recent.set(key, now);
      if (this.recent.size > 2048) this.recent.delete(this.recent.keys().next().value!);
    }
    if (!preview && options.cooldownKey) {
      const previous = this.cooldowns.get(options.cooldownKey) ?? -Infinity;
      if (now - previous < (options.cooldownMs ?? 0)) return false;
      this.cooldowns.set(options.cooldownKey, now);
      if (this.cooldowns.size > 256) this.cooldowns.delete(this.cooldowns.keys().next().value!);
    }
    this.pruneVoices(now);
    const priority = options.priority ?? 1;
    if (this.voices.length >= this.settings.maxVoices) {
      const victim = this.voices
        .filter(voice => voice.priority < priority)
        .sort((a, b) => a.priority - b.priority || a.startedAt - b.startedAt)[0];
      if (!victim) return false;
      this.stopVoice(victim);
    }
    const categoryVoices = this.voices.filter(voice => voice.category === category);
    if (!preview && categoryVoices.length >= Math.max(4, Math.ceil(this.settings.maxVoices * .6))) {
      return false;
    }
    try {
      const buffer = this.bufferFor(preset);
      if (!buffer) return false;
      const context = this.context!;
      const source = context.createBufferSource();
      source.buffer = buffer;
      const variance = options.pitchVariation ?? 0;
      source.playbackRate.value = variance ? clamp(1 + (Math.random() * 2 - 1) * variance, .94, 1.06) : 1;
      const gain = context.createGain();
      gain.gain.value = clamp(options.gain ?? preset.gain, 0, 2);
      const panner = typeof context.createStereoPanner === 'function' ? context.createStereoPanner() : null;
      if (panner) {
        panner.pan.value = clamp(options.pan ?? 0, -1, 1);
        source.connect(gain).connect(panner).connect(this.categories![category]);
      } else {
        source.connect(gain).connect(this.categories![category]);
      }
      const voice: Voice = {
        source, gain, panner, category, priority, startedAt: now,
      };
      this.voices.push(voice);
      source.onended = () => {
        this.voices = this.voices.filter(item => item !== voice);
        try { source.disconnect(); gain.disconnect(); panner?.disconnect(); } catch { /* already disconnected */ }
        this.notify();
      };
      source.start();
      this.notify();
      return true;
    } catch (error) {
      this.lastError = error instanceof Error ? error.message : String(error);
      this.notify();
      return false;
    }
  }

  private queue(preset: SoundPreset, options: RulePlayerOptions) {
    if (this.queued.length >= AUDIO_QUEUE_LIMIT) this.queued.shift();
    this.queued.push({ preset, options: { ...options }, createdAt: performance.now() });
  }

  private flushQueue() {
    if (!this.isEnabled() || !this.queued.length) return;
    const now = performance.now();
    const pending = this.queued.filter(item => now - item.createdAt < 1500);
    this.queued = [];
    for (const item of pending) this.playPreset(item.preset, item.options);
  }

  private pruneVoices(now: number) {
    this.voices = this.voices.filter(voice => {
      if (now - voice.startedAt > 8000) { this.stopVoice(voice); return false; }
      return true;
    });
    for (const [key, at] of this.recent) if (now - at > 60000) this.recent.delete(key);
    for (const [key, at] of this.cooldowns) if (now - at > 60000) this.cooldowns.delete(key);
  }

  private stopVoice(voice: Voice) {
    try { voice.source.onended = null; voice.source.stop(); } catch { /* already stopped */ }
    try { voice.source.disconnect(); voice.gain.disconnect(); voice.panner?.disconnect(); } catch { /* already disconnected */ }
    this.voices = this.voices.filter(item => item !== voice);
  }

  stopAll() {
    for (const voice of [...this.voices]) this.stopVoice(voice);
    this.queued = [];
    this.notify();
  }

  invalidatePreset(id: string) {
    for (const key of [...this.buffers.keys()]) if (key.startsWith(`${id}:`)) this.buffers.delete(key);
  }

  private bufferFor(preset: SoundPreset): AudioBuffer | null {
    const context = this.context;
    if (!context) return null;
    const key = `${preset.id}:${context.sampleRate}:${controlsFingerprint(preset.controls)}`;
    const cached = this.buffers.get(key);
    if (cached) {
      cached.usedAt = performance.now();
      return cached.buffer;
    }
    const samples = renderPresetSamples(preset, context.sampleRate);
    if (!samples.length) return null;
    const buffer = context.createBuffer(1, samples.length, context.sampleRate);
    buffer.getChannelData(0).set(samples);
    this.buffers.set(key, { buffer, bytes: samples.byteLength, usedAt: performance.now() });
    while (this.buffers.size > 96) {
      let oldestKey = '';
      let oldest = Infinity;
      for (const [id, entry] of this.buffers) if (entry.usedAt < oldest) { oldest = entry.usedAt; oldestKey = id; }
      this.buffers.delete(oldestKey);
    }
    return buffer;
  }

  renderSamples(preset: SoundPreset, sampleRate = 44100): Float32Array {
    return renderPresetSamples(preset, sampleRate);
  }

  activeVoices(): number {
    return this.voices.length;
  }

  diagnostics() {
    return {
      state: this.state,
      enabled: this.isEnabled(),
      muted: this.settings.muted,
      volume: this.settings.volume,
      categories: { ...this.settings.categories },
      maxVoices: this.settings.maxVoices,
      voices: this.voices.length,
      queued: this.queued.length,
      cachedBuffers: this.buffers.size,
      error: this.lastError,
    };
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.abort.abort();
    this.stopAll();
    if (this.context) {
      this.context.onstatechange = null;
      try { this.master?.disconnect(); this.compressor?.disconnect(); this.outputHeadroom?.disconnect(); } catch { /* already disconnected */ }
      void this.context.close().catch(() => {});
    }
    this.listeners.clear();
    this.buffers.clear();
  }
}
