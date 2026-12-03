import type { Chart, ContextMenuEvent } from 'openalgo-charts';
export interface ChartAction { id?: string; label: string; run(): void; disabled?: boolean }
/** Shared commands capture a native event once, before a menu can move the cursor. */
export class ChartActionMenu {
  private providers = new Set<(event: ContextMenuEvent) => ChartAction[]>();
  private menu = document.createElement('div'); private abort = new AbortController(); private releases: (() => void)[] = [];
  constructor(chart: Chart, private root: HTMLElement) {
    this.menu.className = 'journal-context-menu'; this.menu.hidden = true;
    this.menu.setAttribute('role', 'menu'); this.menu.setAttribute('aria-label', 'Chart actions'); document.body.append(this.menu);
    this.releases.push(chart.on('contextmenu', event => this.open(event)));
    for (const name of ['pan', 'zoom', 'resize', 'paneMoved', 'data:context'] as const) this.releases.push(chart.on(name, () => this.close()));
    document.addEventListener('pointerdown', event => { if (!this.menu.contains(event.target as Node)) this.close(); }, { capture: true, signal: this.abort.signal });
    this.menu.addEventListener('keydown', event => {
      const items = [...this.menu.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')], index = items.indexOf(document.activeElement as HTMLButtonElement);
      if (event.key === 'Escape') { this.close(); this.root.focus(); }
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') { event.preventDefault(); items[(index + (event.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length]?.focus(); }
    }, { signal: this.abort.signal });
  }
  private actions(event: ContextMenuEvent) { return event.target.kind === 'drawing' ? [] : [...this.providers].flatMap(provider => provider(event)); }
  register(provider: (event: ContextMenuEvent) => ChartAction[]) { this.providers.add(provider); return () => this.providers.delete(provider); }
  /** Axis controls invoke the same registered command as the context menu. */
  invoke(id: string, event: ContextMenuEvent) { const action = this.actions(event).find(action => action.id === id); if (action && !action.disabled) { event.preventDefault(); action.run(); return true; } return false; }
  open(event: ContextMenuEvent) {
    const actions = this.actions(event); if (!actions.length) return; event.preventDefault(); this.close();
    for (const action of actions) {
      const button = document.createElement('button'); button.type = 'button'; button.textContent = action.label; button.setAttribute('role', 'menuitem'); button.disabled = !!action.disabled;
      button.onclick = () => { this.close(); action.run(); }; this.menu.append(button);
    }
    const box = this.root.getBoundingClientRect(); this.menu.hidden = false;
    this.menu.style.left = `${Math.max(0, Math.min(box.left + event.point.x, innerWidth - this.menu.offsetWidth - 8))}px`;
    this.menu.style.top = `${Math.max(0, Math.min(box.top + event.point.y, innerHeight - this.menu.offsetHeight - 8))}px`; this.menu.querySelector('button')?.focus();
  }
  close() { this.menu.hidden = true; this.menu.replaceChildren(); }
  dispose() { this.abort.abort(); this.releases.forEach(release => release()); this.providers.clear(); this.menu.remove(); }
}
