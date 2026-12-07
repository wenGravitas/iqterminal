import {
  MAX_IMPORT_BYTES, MAX_USER_PRESETS, clonePreset, factoryPresets, makePreset, parseImport,
  presetId, presetName, serializedPack, serializedPreset, validatePreset,
  type PresetInput, type SoundPack, type SoundPreset,
} from './preset';

export const PRESET_STORAGE_KEY = 'basis.sound-lab.presets.v1';

export interface PresetStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

function memoryStorage(): PresetStorage {
  const values = new Map<string, string>();
  return {
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => { values.set(key, value); },
  };
}

function browserStorage(): PresetStorage {
  try {
    if (typeof localStorage === 'undefined') return memoryStorage();
    const probe = '__jacktar_probe__';
    localStorage.setItem(probe, '1');
    localStorage.removeItem(probe);
    return localStorage;
  } catch {
    return memoryStorage();
  }
}

export class SoundPresetStore {
  private readonly factory = new Map(factoryPresets().map(preset => [preset.id, preset]));
  private user = new Map<string, SoundPreset>();
  private readonly storage: PresetStorage;
  private readonly listeners = new Set<() => void>();
  storageAvailable = true;
  status = '';

  constructor(storage: PresetStorage = browserStorage()) {
    this.storage = storage;
    this.load();
  }

  private load() {
    try {
      const raw = this.storage.getItem(PRESET_STORAGE_KEY);
      if (!raw) return;
      if (raw.length > MAX_IMPORT_BYTES) throw new Error('Saved presets exceed the local size limit.');
      const value = JSON.parse(raw) as { version?: number; presets?: unknown };
      if (value?.version !== 1 || !Array.isArray(value.presets)) throw new Error('Saved presets use an unsupported format.');
      if (value.presets.length > MAX_USER_PRESETS) throw new Error('Too many saved presets.');
      for (const item of value.presets) {
        try {
          const preset = validatePreset(item, { allowFactory: false });
          if (!this.user.has(preset.id)) this.user.set(preset.id, preset);
        } catch { /* Skip only the invalid record; preserve the rest. */ }
      }
    } catch (error) {
      this.storageAvailable = false;
      this.status = `Saved Jacktar presets could not be loaded: ${error instanceof Error ? error.message : String(error)}`;
    }
  }

  private persist() {
    try {
      this.storage.setItem(PRESET_STORAGE_KEY, JSON.stringify({ version: 1, presets: [...this.user.values()] }));
      this.storageAvailable = true;
      this.status = '';
    } catch {
      this.storageAvailable = false;
      this.status = 'Presets are session-only: local storage is unavailable or full.';
    }
    for (const listener of this.listeners) listener();
  }

  subscribe(listener: () => void) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  list(): SoundPreset[] {
    return [...this.factory.values(), ...this.user.values()];
  }

  get(id: string): SoundPreset | undefined {
    const value = this.factory.get(id) ?? this.user.get(id);
    return value ? clonePreset(value, { factory: value.factory }) : undefined;
  }

  isFactory(id: string): boolean {
    return this.factory.has(id);
  }

  userCount(): number {
    return this.user.size;
  }

  save(value: SoundPreset): SoundPreset {
    const preset = validatePreset(value, { allowFactory: false });
    if (this.factory.has(preset.id)) throw new Error('Factory presets are immutable. Duplicate it first.');
    if (!this.user.has(preset.id) && this.user.size >= MAX_USER_PRESETS) throw new Error(`Maximum ${MAX_USER_PRESETS} custom presets.`);
    this.user.set(preset.id, preset);
    this.persist();
    return clonePreset(preset);
  }

  create(input: PresetInput): SoundPreset {
    if (this.user.size >= MAX_USER_PRESETS) throw new Error(`Maximum ${MAX_USER_PRESETS} custom presets.`);
    const preset = makePreset({
      ...input,
      id: this.availableId(input.id ?? `preset-${crypto.randomUUID()}`),
      factory: false,
    }, false);
    this.user.set(preset.id, preset);
    this.persist();
    return clonePreset(preset);
  }

  duplicate(source: SoundPreset, name?: string): SoundPreset {
    if (this.user.size >= MAX_USER_PRESETS) throw new Error(`Maximum ${MAX_USER_PRESETS} custom presets.`);
    const copy = clonePreset(source, {
      id: this.availableId(`preset-${crypto.randomUUID()}`),
      name: presetName(name ?? `${source.name} copy`),
      factory: false,
    });
    this.user.set(copy.id, copy);
    this.persist();
    return clonePreset(copy);
  }

  rename(id: string, name: string): SoundPreset {
    const source = this.user.get(id);
    if (!source) throw new Error('Factory presets cannot be renamed. Duplicate it first.');
    const next = { ...source, name: presetName(name) };
    this.user.set(id, next);
    this.persist();
    return clonePreset(next);
  }

  remove(id: string): void {
    if (!this.user.delete(id)) throw new Error('Only custom presets can be deleted.');
    this.persist();
  }

  removeAllUser(): void {
    this.user.clear();
    this.persist();
  }

  import(text: string): { added: number; kind: 'preset' | 'pack'; name: string } {
    if (text.length > MAX_IMPORT_BYTES) throw new Error('Import is too large.');
    const parsed = parseImport(text);
    const incoming = parsed.kind === 'preset' ? [parsed.preset] : parsed.pack.presets;
    if (this.user.size + incoming.length > MAX_USER_PRESETS) throw new Error(`Maximum ${MAX_USER_PRESETS} custom presets.`);
    const added: SoundPreset[] = [];
    try {
      for (const preset of incoming) {
        if (this.user.has(preset.id)) {
          const copy = clonePreset(preset, { id: this.availableId(preset.id), name: presetName(`${preset.name} copy`), factory: false });
          this.user.set(copy.id, copy);
          added.push(copy);
        } else {
          const next = { ...preset, factory: false };
          this.user.set(next.id, next);
          added.push(next);
        }
      }
    } catch (error) {
      for (const preset of added) this.user.delete(preset.id);
      throw error;
    }
    this.persist();
    return {
      added: added.length,
      kind: parsed.kind,
      name: parsed.kind === 'pack' ? parsed.pack.name : added[0]?.name ?? 'Preset',
    };
  }

  exportPreset(id: string): string {
    const preset = this.get(id);
    if (!preset) throw new Error('Preset not found.');
    return serializedPreset(clonePreset(preset, { factory: false }));
  }

  exportPack(name = 'Jacktar sound pack'): string {
    const presets = [...this.user.values()].map(preset => clonePreset(preset, { factory: false }));
    if (!presets.length) throw new Error('No custom presets to export.');
    return serializedPack(name, presets);
  }

  private availableId(preferred: string): string {
    let base: string;
    try { base = presetId(preferred); } catch { base = `preset-${crypto.randomUUID()}`; }
    if (!this.user.has(base) && !this.factory.has(base)) return base;
    const trimmed = base.replace(/[-._]\d+$/, '').slice(0, 48);
    for (let index = 2; index < 1000; index++) {
      const candidate = `${trimmed}-${index}`;
      if (!this.user.has(candidate) && !this.factory.has(candidate)) return candidate;
    }
    return `preset-${crypto.randomUUID()}`;
  }
}

export function parsePackText(text: string): SoundPack {
  const parsed = parseImport(text);
  if (parsed.kind !== 'pack') throw new Error('Import a sound pack JSON file.');
  return parsed.pack;
}

export const soundPresetStore = new SoundPresetStore();
