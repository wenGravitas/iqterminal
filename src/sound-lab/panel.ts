import './sound-lab.css';
import type { IContentRenderer, IDockviewPanelProps } from 'dockview-core';
import { audioEngine, soundRules } from '../audio/sound-lab';
import { soundPresetStore } from '../audio/store';
import {
  DEFAULT_CONTROLS, WAVEFORMS, makePreset, sanitizeControls, soundDuration,
  type SoundPreset, type SynthControls, type Waveform,
} from '../audio/preset';
import { EVENT_RULE_IDS, EVENT_RULE_LABELS, type EventRuleId } from '../audio/rules';

const BASIC_CONTROLS: Array<{ key: keyof SynthControls; label: string; min: number; max: number; step: number }> = [
  { key: 'pitch', label: 'Pitch', min: 20, max: 4000, step: 1 },
  { key: 'pitchSweep', label: 'Pitch sweep', min: -3000, max: 3000, step: 1 },
  { key: 'attack', label: 'Attack', min: 0, max: 2, step: .001 },
  { key: 'sustain', label: 'Sustain', min: .01, max: 3, step: .01 },
  { key: 'release', label: 'Release', min: .01, max: 3, step: .01 },
  { key: 'volume', label: 'Volume', min: 0, max: 1, step: .01 },
];

const ADVANCED_CONTROLS: Array<{ key: keyof SynthControls; label: string; min: number; max: number; step: number }> = [
  { key: 'randomness', label: 'Randomness', min: 0, max: 1, step: .01 },
  { key: 'shapeCurve', label: 'Shape curve', min: .1, max: 3, step: .01 },
  { key: 'deltaSlide', label: 'Sweep acceleration', min: -2, max: 2, step: .01 },
  { key: 'pitchJump', label: 'Pitch jump', min: -3000, max: 3000, step: 1 },
  { key: 'pitchJumpTime', label: 'Pitch jump time', min: 0, max: 2, step: .01 },
  { key: 'repeatTime', label: 'Repeat time', min: 0, max: 2, step: .01 },
  { key: 'noise', label: 'Noise', min: 0, max: 1, step: .01 },
  { key: 'modulation', label: 'Modulation speed', min: 0, max: 200, step: 1 },
  { key: 'bitCrush', label: 'Bit crush', min: 0, max: 1, step: .01 },
  { key: 'delay', label: 'Echo delay', min: 0, max: 2, step: .01 },
  { key: 'sustainVolume', label: 'Sustain level', min: 0, max: 1, step: .01 },
  { key: 'decay', label: 'Decay', min: 0, max: 2, step: .01 },
  { key: 'tremolo', label: 'Tremolo', min: 0, max: 1, step: .01 },
  { key: 'filter', label: 'Filter', min: -20, max: 20, step: .1 },
];

const timeControls = new Set<keyof SynthControls>(['attack', 'sustain', 'release', 'pitchJumpTime', 'repeatTime', 'delay', 'decay']);
const percentControls = new Set<keyof SynthControls>(['volume', 'randomness', 'noise', 'bitCrush', 'sustainVolume', 'tremolo']);
const hertzControls = new Set<keyof SynthControls>(['pitch', 'pitchSweep', 'pitchJump', 'modulation']);

function formatControl(key: keyof SynthControls, value: number): string {
  if (percentControls.has(key)) return `${Math.round(value * 100)}%`;
  if (hertzControls.has(key)) return `${Math.round(value)} Hz`;
  if (timeControls.has(key)) return value === 0 ? 'Off' : `${value.toFixed(2)} s`;
  return value.toFixed(2);
}

function button(label: string, action: () => void, className = ''): HTMLButtonElement {
  const element = document.createElement('button');
  element.type = 'button'; element.textContent = label;
  if (className) element.className = className;
  element.onclick = action;
  return element;
}

export class SoundLabPanel implements IContentRenderer {
  readonly element = document.createElement('section');
  private readonly toolbar = document.createElement('header');
  private readonly body = document.createElement('div');
  private readonly status = document.createElement('footer');
  private readonly presetSelect = document.createElement('select');
  private readonly nameInput = document.createElement('input');
  private readonly gainInput = document.createElement('input');
  private readonly gainOutput = document.createElement('output');
  private readonly canvas = document.createElement('canvas');
  private readonly waveMeta = document.createElement('div');
  private readonly basic = document.createElement('div');
  private readonly advanced = document.createElement('div');
  private readonly mixer = document.createElement('div');
  private readonly rules = document.createElement('div');
  private readonly imports = document.createElement('input');
  private readonly saveButton = document.createElement('button');
  private readonly deleteButton = document.createElement('button');
  private readonly factoryNote = document.createElement('p');
  private draft!: SoundPreset;
  private dirty = false;
  private dead = false;
  private renderTimer?: ReturnType<typeof setTimeout>;
  private readonly abort = new AbortController();
  private readonly releasePresets: () => void;
  private readonly releaseRules: () => void;
  private mixerEditing = false;
  private readonly releaseEngine: () => void;
  private resizeObserver?: ResizeObserver;

  constructor() {
    this.element.className = 'sound-lab';
    this.element.setAttribute('aria-label', 'Jacktar Sound Lab');
    this.toolbar.className = 'sound-lab-toolbar';
    this.body.className = 'sound-lab-body';
    this.status.className = 'sound-lab-status';
    this.status.setAttribute('role', 'status');
    this.presetSelect.className = 'sound-lab-preset-select';
    this.presetSelect.setAttribute('aria-label', 'Sound preset');
    this.nameInput.type = 'text'; this.nameInput.maxLength = 64; this.nameInput.setAttribute('aria-label', 'Preset name');
    this.gainInput.type = 'range'; this.gainInput.min = '0'; this.gainInput.max = '150'; this.gainInput.step = '1'; this.gainInput.setAttribute('aria-label', 'Preset default gain');
    this.imports.type = 'file'; this.imports.accept = 'application/json,.json'; this.imports.hidden = true; this.imports.setAttribute('aria-label', 'Import preset or sound pack');
    this.canvas.className = 'sound-lab-canvas'; this.canvas.setAttribute('role', 'img'); this.canvas.setAttribute('aria-label', 'Generated waveform preview');
    this.waveMeta.className = 'sound-lab-wave-meta';

    const play = button('Preview', () => void this.preview(), 'primary');
    const random = button('Randomise', () => this.randomise());
    const create = button('New', () => this.createPreset());
    this.saveButton.type = 'button'; this.saveButton.textContent = 'Save'; this.saveButton.onclick = () => this.save();
    const duplicate = button('Duplicate', () => this.duplicate());
    const rename = button('Rename', () => { this.nameInput.focus(); this.nameInput.select(); this.setStatus('Edit the name, then Save.'); });
    this.deleteButton.type = 'button'; this.deleteButton.textContent = 'Delete'; this.deleteButton.onclick = () => this.remove();
    const restore = button('Reset', () => this.resetControls());
    const exportPreset = button('Export', () => this.exportPreset());
    const exportPack = button('Export pack', () => this.exportPack());
    const importButton = button('Import', () => this.imports.click());
    this.imports.onchange = () => void this.importFile();
    this.toolbar.append(this.presetSelect, play, random, create, this.saveButton, duplicate, rename, this.deleteButton, restore, exportPreset, exportPack, importButton, this.imports);
    this.element.append(this.toolbar, this.body, this.status);

    this.body.append(
      this.buildWaveCard(),
      this.buildIdentity(),
      this.buildSection('Basic synth', this.basic, true),
      this.buildSection('Advanced ZzFX', this.advanced, false),
      this.buildSection('Mixer & audio output', this.mixer, false),
      this.buildSection('Event to sound rules', this.rules, false),
      this.buildIOSection(),
    );
    this.factoryNote.className = 'sound-lab-note';
    this.body.append(this.factoryNote);

    this.presetSelect.onchange = () => this.load(this.presetSelect.value);
    this.nameInput.oninput = () => { this.draft.name = this.nameInput.value; this.markDirty(); };
    this.gainInput.oninput = () => { this.draft.gain = Number(this.gainInput.value) / 100; this.gainOutput.textContent = `${this.gainInput.value}%`; this.markDirty(); };

    this.releasePresets = soundPresetStore.subscribe(() => this.refreshPresetOptions());
    this.releaseRules = () => {};
    this.releaseEngine = audioEngine.subscribe(() => this.renderMixer());
    window.addEventListener('iqterminal-open-sound-lab', () => { this.body.scrollTop = 0; }, { signal: this.abort.signal });

    this.refreshPresetOptions();
    this.load(soundPresetStore.list()[0]!.id);
  }

  init(params: IDockviewPanelProps) {
    params.api.setTitle('Sound Lab');
    this.resizeObserver = new ResizeObserver(() => this.renderWave());
    this.resizeObserver.observe(this.canvas);
  }

  draw() {
    if (!this.dead) this.renderWave();
  }

  private buildWaveCard(): HTMLElement {
    const card = document.createElement('div');
    card.className = 'sound-lab-wave-card';
    card.append(this.canvas, this.waveMeta);
    return card;
  }

  private buildIdentity(): HTMLElement {
    const card = document.createElement('div');
    card.className = 'sound-lab-identity';
    const name = document.createElement('label'); name.className = 'sound-lab-field';
    name.append(document.createTextNode('Name'), this.nameInput);
    const gain = document.createElement('label'); gain.className = 'sound-lab-field sound-lab-gain';
    gain.append(document.createTextNode('Default gain'), this.gainInput, this.gainOutput);
    card.append(name, gain);
    return card;
  }

  private buildSection(title: string, content: HTMLElement, open: boolean): HTMLElement {
    const details = document.createElement('details');
    details.className = 'sound-lab-section';
    details.open = open;
    const summary = document.createElement('summary'); summary.textContent = title;
    content.className = 'sound-lab-controls';
    details.append(summary, content);
    return details;
  }

  private buildIOSection(): HTMLElement {
    const details = document.createElement('details');
    details.className = 'sound-lab-section';
    const summary = document.createElement('summary'); summary.textContent = 'Preset library';
    const content = document.createElement('div'); content.className = 'sound-lab-controls';
    const hint = document.createElement('p'); hint.className = 'sound-lab-note';
    hint.textContent = 'Imports are data-only. Factory presets are immutable; duplicate one to edit it. Sound packs never execute code.';
    const restore = button('Remove all custom presets', () => this.restoreFactory());
    content.append(hint, restore);
    details.append(summary, content);
    return details;
  }

  private load(id: string) {
    const preset = soundPresetStore.get(id);
    if (!preset) return;
    this.draft = preset;
    this.dirty = false;
    this.nameInput.value = preset.name;
    this.gainInput.value = String(Math.round(preset.gain * 100));
    this.gainOutput.textContent = `${Math.round(preset.gain * 100)}%`;
    this.presetSelect.value = preset.id;
    this.factoryNote.textContent = preset.factory ? 'Factory preset · edit controls for preview, then Duplicate to keep changes.' : 'Custom preset · Save writes changes to this browser.';
    this.saveButton.textContent = preset.factory ? 'Save copy' : 'Save';
    this.deleteButton.disabled = preset.factory;
    this.renderBasic();
    this.renderAdvanced();
    this.renderMixer();
    this.renderRules();
    this.queueWave();
    this.setStatus(preset.factory ? 'Factory preset loaded. Changes require Duplicate.' : 'Custom preset loaded.');
  }

  private refreshPresetOptions() {
    const selected = this.draft?.id;
    const groups = [['Factory sounds', true], ['Custom sounds', false]] as const;
    const fragment = document.createDocumentFragment();
    for (const [label, factory] of groups) {
      const presets = soundPresetStore.list().filter(preset => preset.factory === factory);
      if (!presets.length) continue;
      const group = document.createElement('optgroup'); group.label = label;
      for (const preset of presets) group.append(new Option(preset.name, preset.id));
      fragment.append(group);
    }
    this.presetSelect.replaceChildren(fragment);
    if (selected && soundPresetStore.get(selected)) this.presetSelect.value = selected;
    this.renderRules();
  }

  private markDirty() {
    this.dirty = true;
    this.queueWave();
  }

  private setStatus(text: string) {
    this.status.textContent = text;
  }

  private queueWave() {
    clearTimeout(this.renderTimer);
    this.renderTimer = setTimeout(() => this.renderWave(), 90);
  }

  private renderWave() {
    if (this.dead || !this.draft) return;
    const rect = this.canvas.getBoundingClientRect();
    const width = Math.max(120, Math.round(rect.width || this.canvas.clientWidth || 280));
    const height = Math.max(56, Math.round(rect.height || 84));
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    if (this.canvas.width !== Math.round(width * dpr) || this.canvas.height !== Math.round(height * dpr)) {
      this.canvas.width = Math.round(width * dpr);
      this.canvas.height = Math.round(height * dpr);
    }
    const context = this.canvas.getContext('2d');
    if (!context) return;
    context.setTransform(dpr, 0, 0, dpr, 0, 0);
    context.clearRect(0, 0, width, height);
    const controls = sanitizeControls(this.draft.controls);
    const styles = getComputedStyle(this.element);
    const ink = styles.getPropertyValue('--trade-color').trim() || styles.getPropertyValue('--up').trim() || '#7fbf8a';
    const grid = styles.getPropertyValue('--border-soft').trim() || '#333';
    context.strokeStyle = grid; context.lineWidth = 1;
    context.beginPath(); context.moveTo(0, height / 2); context.lineTo(width, height / 2); context.stroke();
    let samples: Float32Array;
    try { samples = audioEngine.renderSamples({ ...this.draft, controls }, 32000); } catch { this.waveMeta.textContent = 'Waveform unavailable'; return; }
    if (!samples.length) { this.waveMeta.textContent = 'No generated samples'; return; }
    const columns = Math.max(1, Math.floor(width));
    const step = samples.length / columns;
    context.fillStyle = ink;
    for (let column = 0; column < columns; column++) {
      const start = Math.floor(column * step);
      const end = Math.max(start + 1, Math.floor((column + 1) * step));
      let min = 1, max = -1;
      for (let index = start; index < end && index < samples.length; index++) {
        const value = samples[index]!;
        if (value < min) min = value;
        if (value > max) max = value;
      }
      if (min > max) continue;
      const top = height / 2 - max * height * .46;
      const bottom = height / 2 - min * height * .46;
      context.fillRect(column, top, 1, Math.max(1, bottom - top));
    }
    const duration = soundDuration(controls);
    let peak = 0, rms = 0;
    for (const sample of samples) { peak = Math.max(peak, Math.abs(sample)); rms += sample * sample; }
    this.waveMeta.textContent = `${duration.toFixed(2)} s · ${samples.length.toLocaleString()} samples · peak ${(peak * 100).toFixed(0)}% · RMS ${(Math.sqrt(rms / samples.length) * 100).toFixed(0)}%`;
  }

  private control(parent: HTMLElement, definition: { key: keyof SynthControls; label: string; min: number; max: number; step: number }) {
    const label = document.createElement('label');
    label.className = 'sound-lab-control';
    const name = document.createElement('span'); name.textContent = definition.label;
    const output = document.createElement('output');
    const value = Number(this.draft.controls[definition.key]);
    output.textContent = formatControl(definition.key, value);
    const input = document.createElement('input');
    input.type = 'range'; input.min = String(definition.min); input.max = String(definition.max); input.step = String(definition.step);
    input.value = String(value); input.setAttribute('aria-label', definition.label);
    input.oninput = () => {
      (this.draft.controls[definition.key] as number) = Number(input.value);
      output.textContent = formatControl(definition.key, Number(input.value));
      this.markDirty();
    };
    label.append(name, output, input);
    parent.append(label);
    return input;
  }

  private renderBasic() {
    this.basic.replaceChildren();
    const waveform = document.createElement('label');
    waveform.className = 'sound-lab-control';
    const name = document.createElement('span'); name.textContent = 'Waveform';
    const select = document.createElement('select'); select.setAttribute('aria-label', 'Waveform');
    for (const shape of WAVEFORMS) select.add(new Option(shape.label, String(shape.value)));
    select.value = String(this.draft.controls.waveform);
    select.onchange = () => { this.draft.controls.waveform = Number(select.value) as Waveform; this.markDirty(); };
    waveform.append(name, select); this.basic.append(waveform);
    const duration = document.createElement('label');
    duration.className = 'sound-lab-control';
    const durationName = document.createElement('span'); durationName.textContent = 'Duration';
    const durationOutput = document.createElement('output');
    const updateDuration = () => { durationOutput.textContent = `${soundDuration(this.draft.controls).toFixed(2)} s`; };
    updateDuration();
    const durationInput = document.createElement('input');
    durationInput.type = 'range'; durationInput.min = '.04'; durationInput.max = '4'; durationInput.step = '.01';
    durationInput.value = String(soundDuration(this.draft.controls)); durationInput.setAttribute('aria-label', 'Duration');
    durationInput.oninput = () => {
      const target = Number(durationInput.value);
      const fixed = this.draft.controls.attack + this.draft.controls.decay + this.draft.controls.release + this.draft.controls.delay;
      this.draft.controls.sustain = Math.max(.01, Math.min(3, target - fixed));
      durationOutput.textContent = `${soundDuration(this.draft.controls).toFixed(2)} s`;
      this.markDirty();
    };
    duration.append(durationName, durationOutput, durationInput); this.basic.append(duration);
    for (const definition of BASIC_CONTROLS) this.control(this.basic, definition);
  }

  private renderAdvanced() {
    this.advanced.replaceChildren();
    for (const definition of ADVANCED_CONTROLS) this.control(this.advanced, definition);
  }

  private renderMixer() {
    if (this.mixerEditing) return;
    this.mixer.replaceChildren();
    const status = document.createElement('p'); status.className = 'sound-lab-note';
    status.textContent = audioEngine.isEnabled() ? `Audio running · ${audioEngine.activeVoices()} active voice${audioEngine.activeVoices() === 1 ? '' : 's'}` : audioEngine.error || 'Audio is suspended. Enable it with a user gesture.';
    const enable = button(audioEngine.isEnabled() ? 'Audio enabled' : 'Enable audio', () => void this.enableAudio());
    enable.disabled = audioEngine.isEnabled();
    const mute = document.createElement('label'); mute.className = 'sound-lab-toggle';
    const muteInput = document.createElement('input'); muteInput.type = 'checkbox'; muteInput.checked = audioEngine.settings.muted; muteInput.setAttribute('aria-label', 'Mute all Jacktar audio');
    muteInput.onchange = () => { audioEngine.setMuted(muteInput.checked); this.renderMixer(); };
    mute.append(muteInput, document.createTextNode('Mute all Jacktar audio'));
    this.mixer.append(enable, status, mute);
    const volume = this.mixerRange('Master volume', audioEngine.settings.volume, value => audioEngine.setVolume(value));
    this.mixer.append(volume);
    for (const category of ['trade', 'liquidation', 'alerts', 'preview'] as const) {
      const label = category[0]!.toUpperCase() + category.slice(1);
      this.mixer.append(this.mixerRange(`${label} gain`, audioEngine.settings.categories[category], value => audioEngine.setCategoryGain(category, value)));
    }
    this.mixer.append(this.mixerRange('Polyphony limit', audioEngine.settings.maxVoices, value => audioEngine.setMaxVoices(value), 4, 24, 1));
    this.mixer.append(button('Reset mixer', () => {
      audioEngine.setMuted(false); audioEngine.setVolume(.75);
      for (const category of ['trade', 'liquidation', 'alerts', 'preview'] as const) audioEngine.setCategoryGain(category, category === 'trade' ? .9 : category === 'liquidation' ? .95 : category === 'alerts' ? .85 : .8);
      audioEngine.setMaxVoices(16); this.renderMixer();
    }));
  }

  private mixerRange(label: string, value: number, apply: (value: number) => void, min = 0, max = 1, step = .01): HTMLElement {
    const wrapper = document.createElement('label'); wrapper.className = 'sound-lab-control sound-lab-mixer-control';
    const name = document.createElement('span'); name.textContent = label;
    const output = document.createElement('output');
    const percent = max <= 1;
    const format = (current: number) => percent ? `${Math.round(current * 100)}%` : `${Math.round(current)}`;
    output.textContent = format(value);
    const input = document.createElement('input'); input.type = 'range';
    input.min = String(min); input.max = String(max); input.step = String(step); input.value = String(value);
    input.setAttribute('aria-label', label);
    input.oninput = () => { const next = Number(input.value); output.textContent = format(next); this.mixerEditing = true; apply(next); };
    input.onchange = () => { this.mixerEditing = false; this.renderMixer(); };
    wrapper.append(name, output, input); return wrapper;
  }

  private renderRules() {
    this.rules.replaceChildren();
    const master = document.createElement('label'); master.className = 'sound-lab-toggle';
    const masterInput = document.createElement('input'); masterInput.type = 'checkbox'; masterInput.checked = soundRules.settings.enabled; masterInput.setAttribute('aria-label', 'Enable Jacktar event rules');
    masterInput.onchange = () => { soundRules.setEnabled(masterInput.checked); this.renderRules(); };
    master.append(masterInput, document.createTextNode('Enable event-to-sound rules'));
    this.rules.append(master);
    const note = document.createElement('p'); note.className = 'sound-lab-note';
    note.textContent = 'Tiers set to “jacktar” use these rules. Buy sounds pan right, sell sounds pan left; size bands add gain.';
    this.rules.append(note);
    for (const id of EVENT_RULE_IDS) this.rules.append(this.ruleRow(id));
    this.rules.append(button('Reset rules', () => { soundRules.reset(); this.renderRules(); this.setStatus('Event rules restored to factory defaults.'); }));
  }

  private ruleRow(id: EventRuleId): HTMLElement {
    const rule = soundRules.settings.rules[id];
    const row = document.createElement('div'); row.className = 'sound-lab-rule';
    const enabled = document.createElement('input'); enabled.type = 'checkbox'; enabled.checked = rule.enabled;
    enabled.setAttribute('aria-label', `Enable ${EVENT_RULE_LABELS[id]}`); enabled.onchange = () => soundRules.update(id, { enabled: enabled.checked });
    const title = document.createElement('strong'); title.textContent = EVENT_RULE_LABELS[id];
    const preset = document.createElement('select'); preset.setAttribute('aria-label', `${EVENT_RULE_LABELS[id]} preset`);
    for (const item of soundPresetStore.list()) preset.add(new Option(`${item.factory ? '' : '★ '}${item.name}`, item.id));
    preset.value = rule.presetId;
    preset.onchange = () => soundRules.update(id, { presetId: preset.value });
    const test = button('▷', () => {
      void audioEngine.enable().then(enabled => {
        if (!enabled) { this.setStatus(audioEngine.error || 'Audio unavailable.'); return; }
        audioEngine.playPreset(preset.value, { category: id.startsWith('liquidation') ? 'liquidation' : 'trade', gain: rule.gain, pan: rule.pan, priority: 4 });
        this.setStatus(`Previewing ${EVENT_RULE_LABELS[id]} · not a live event.`);
      });
    }); test.setAttribute('aria-label', `Preview ${EVENT_RULE_LABELS[id]}`); test.title = 'Preview rule sound';
    const gain = this.compactRange('Gain', Math.round(rule.gain * 100), 0, 150, 1, value => soundRules.update(id, { gain: value / 100 }), '%');
    const pan = this.compactRange('Pan', Math.round(rule.pan * 100), -100, 100, 1, value => soundRules.update(id, { pan: value / 100 }), '');
    const cooldown = this.compactRange('Cooldown', rule.cooldownMs, 0, 60000, 50, value => soundRules.update(id, { cooldownMs: value }), 'ms');
    row.append(enabled, title, preset, test, gain, pan, cooldown);
    return row;
  }

  private compactRange(label: string, value: number, min: number, max: number, step: number, apply: (value: number) => void, suffix: string): HTMLElement {
    const wrapper = document.createElement('label'); wrapper.className = 'sound-lab-compact';
    const name = document.createElement('span'); name.textContent = label;
    const output = document.createElement('output'); output.textContent = `${value}${suffix}`;
    const input = document.createElement('input'); input.type = 'range'; input.min = String(min); input.max = String(max); input.step = String(step); input.value = String(value);
    input.setAttribute('aria-label', label);
    input.oninput = () => { const next = Number(input.value); output.textContent = `${next}${suffix}`; apply(next); };
    wrapper.append(name, output, input); return wrapper;
  }

  private async enableAudio() {
    const enabled = await audioEngine.enable();
    this.renderMixer();
    this.setStatus(enabled ? 'Audio enabled.' : audioEngine.error || 'Audio unavailable or blocked by the browser.');
  }

  private async preview() {
    const enabled = await audioEngine.enable();
    if (!enabled) { this.setStatus(audioEngine.error || 'Audio unavailable. Enable sound in your browser.'); return; }
    const played = audioEngine.previewPreset(this.draft);
    this.setStatus(played ? `Previewing ${this.draft.name}${this.dirty ? ' · unsaved edits' : ''}.` : 'Preview could not start. Check the mixer mute and gains.');
  }

  private save() {
    try {
      if (soundPresetStore.isFactory(this.draft.id)) { this.duplicate(); return; }
      const next = makePreset({
        id: this.draft.id,
        name: this.nameInput.value,
        description: this.draft.description,
        gain: this.draft.gain,
        factory: false,
        controls: this.draft.controls,
      }, false);
      const saved = soundPresetStore.save(next);
      audioEngine.invalidatePreset(saved.id);
      this.draft = soundPresetStore.get(saved.id)!;
      this.dirty = false;
      this.presetSelect.value = saved.id;
      this.refreshPresetOptions();
      this.setStatus(`Saved ${saved.name} to this browser.`);
    } catch (error) {
      this.setStatus(error instanceof Error ? error.message : String(error));
    }
  }

  private duplicate() {
    try {
      const copy = soundPresetStore.duplicate(this.draft, `${this.draft.name} copy`);
      this.load(copy.id);
      this.setStatus(`Duplicated as ${copy.name}. Save edits when ready.`);
    } catch (error) { this.setStatus(error instanceof Error ? error.message : String(error)); }
  }

  private createPreset() {
    try {
      const preset = soundPresetStore.create({
        name: 'New sound',
        gain: .7,
        controls: { ...DEFAULT_CONTROLS, pitch: 660, sustain: .16, release: .22 },
      });
      this.load(preset.id);
      this.setStatus('New custom preset created. Edit and Save.');
    } catch (error) { this.setStatus(error instanceof Error ? error.message : String(error)); }
  }

  private remove() {
    try {
      if (soundPresetStore.isFactory(this.draft.id)) throw new Error('Factory presets cannot be deleted.');
      const name = this.draft.name;
      soundPresetStore.remove(this.draft.id);
      audioEngine.invalidatePreset(this.draft.id);
      const next = soundPresetStore.list()[0]!;
      this.load(next.id);
      this.setStatus(`Deleted ${name}.`);
    } catch (error) { this.setStatus(error instanceof Error ? error.message : String(error)); }
  }

  private resetControls() {
    this.draft.controls = { ...DEFAULT_CONTROLS };
    this.draft.gain = .7;
    this.gainInput.value = '70'; this.gainOutput.textContent = '70%';
    this.renderBasic(); this.renderAdvanced(); this.markDirty();
    this.setStatus('Controls reset. Save to keep the change.');
  }

  private randomise() {
    const random = (min: number, max: number) => min + Math.random() * (max - min);
    const waveforms = [0, 1, 2, 5] as const;
    this.draft.controls = {
      ...DEFAULT_CONTROLS,
      waveform: waveforms[Math.floor(Math.random() * waveforms.length)]!,
      pitch: Math.round(random(110, 1800)),
      pitchSweep: Math.round(random(-700, 700)),
      attack: Number(random(0, .03).toFixed(3)),
      sustain: Number(random(.05, .32).toFixed(2)),
      release: Number(random(.08, .4).toFixed(2)),
      volume: Number(random(.32, .62).toFixed(2)),
      shapeCurve: Number(random(.8, 1.8).toFixed(2)),
      modulation: Math.round(random(0, 9)),
      filter: Number(random(0, 10).toFixed(1)),
      tremolo: Math.random() < .25 ? Number(random(.1, .5).toFixed(2)) : 0,
      repeatTime: Math.random() < .25 ? Number(random(.08, .24).toFixed(2)) : 0,
      pitchJump: Math.random() < .2 ? Math.round(random(-300, 600)) : 0,
      pitchJumpTime: .1,
    };
    this.renderBasic(); this.renderAdvanced(); this.markDirty();
    this.setStatus('Randomised for preview. Nothing is saved yet.');
  }

  private importFile() {
    const file = this.imports.files?.[0];
    this.imports.value = '';
    if (!file) return;
    if (file.size > 512 * 1024) { this.setStatus('Import is too large.'); return; }
    const reader = new FileReader();
    reader.onerror = () => this.setStatus('Import could not be read.');
    reader.onload = () => {
      try {
        const result = soundPresetStore.import(String(reader.result ?? ''));
        this.refreshPresetOptions();
        const newest = [...soundPresetStore.list()].reverse().find(preset => !preset.factory);
        if (newest) this.load(newest.id);
        this.setStatus(`Imported ${result.added} preset${result.added === 1 ? '' : 's'} from ${result.name}.`);
      } catch (error) { this.setStatus(error instanceof Error ? error.message : String(error)); }
    };
    reader.readAsText(file);
  }

  private exportPreset() {
    try {
      const text = soundPresetStore.exportPreset(this.draft.id);
      this.download(`${this.draft.name.replace(/[^a-z0-9._-]+/gi, '-').toLowerCase()}.jacktar.json`, text);
      this.setStatus('Preset exported.');
    } catch (error) { this.setStatus(error instanceof Error ? error.message : String(error)); }
  }

  private exportPack() {
    try {
      const text = soundPresetStore.exportPack();
      this.download('jacktar-sound-pack.json', text);
      this.setStatus(`Exported ${soundPresetStore.userCount()} custom preset${soundPresetStore.userCount() === 1 ? '' : 's'}.`);
    } catch (error) { this.setStatus(error instanceof Error ? error.message : String(error)); }
  }

  private download(name: string, text: string) {
    const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url; link.download = name; link.click();
    setTimeout(() => URL.revokeObjectURL(url), 0);
  }

  private restoreFactory() {
    if (!soundPresetStore.userCount()) { soundRules.reset(); this.setStatus('No custom presets. Event rules restored.'); return; }
    if (!confirm('Remove all custom Jacktar presets and reset event rules? Factory sounds remain.')) return;
    soundPresetStore.removeAllUser();
    soundRules.reset();
    this.refreshPresetOptions();
    this.load(soundPresetStore.list()[0]!.id);
    this.setStatus('Factory library and event rules restored.');
  }

  dispose() {
    if (this.dead) return;
    this.dead = true;
    clearTimeout(this.renderTimer);
    this.abort.abort();
    this.resizeObserver?.disconnect();
    this.releasePresets();
    this.releaseRules();
    this.releaseEngine();
    this.element.remove();
  }
}
