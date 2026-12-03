export function node<K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text = '') {
  const result = document.createElement(tag); result.className = className; result.textContent = text; return result;
}
const paths = {
  clock: '<circle cx="8" cy="8.5" r="5"/><path d="M8 5.5v3.2l2 1.3M3 1.5l-2 2M13 1.5l2 2"/>',
  plus: '<path d="M8 3v10M3 8h10"/>', search: '<circle cx="6.5" cy="6.5" r="4"/><path d="m9.5 9.5 4 4"/>',
  more: '<path d="M3 8h.1M8 8h.1M13 8h.1" stroke-width="2.4"/>',
  close: '<path d="m4 4 8 8M12 4l-8 8"/>',
};
export function alertIcon(name: keyof typeof paths) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 16 16'); svg.setAttribute('width', '14'); svg.setAttribute('height', '14'); svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('stroke-linecap', 'round'); svg.setAttribute('fill', 'none'); svg.setAttribute('stroke', 'currentColor'); svg.setAttribute('stroke-width', '1.2'); svg.innerHTML = paths[name]; return svg;
}
export function iconButton(label: string, icon: keyof typeof paths, run: () => void) {
  const button = node('button', 'alerts-icon'); button.type = 'button'; button.title = label; button.setAttribute('aria-label', label); button.append(alertIcon(icon)); button.onclick = run; return button;
}
