/** Keep the existing wall evidence text, presented in the shared indicator card. */
export function renderOrderWallTooltip(element: HTMLElement, text: string) {
  const lines = text.split('\n');
  const rows = lines.map((line, index) => {
    const row = document.createElement('div');
    row.className = index === 0 ? 'positioning-tooltip-heading'
      : line.startsWith('Resting notional') || line.startsWith('Historical notional unavailable')
        ? 'positioning-tooltip-total' : 'positioning-tooltip-muted positioning-tooltip-status';
    const content = document.createElement(index === 0 ? 'strong' : 'span');
    content.textContent = line; row.append(content);
    return row;
  });
  element.replaceChildren(...rows);
}

export function orderWallTooltipPosition(anchor: { x: number; y: number }, card: { width: number; height: number }, bounds: { width: number; height: number }) {
  const inset = 4, gap = 12;
  const right = anchor.x + gap;
  const left = right + card.width <= bounds.width - inset ? right : anchor.x - card.width - gap;
  return {
    left: Math.max(inset, Math.min(bounds.width - card.width - inset, left)),
    top: Math.max(inset, Math.min(bounds.height - card.height - inset, anchor.y - card.height / 2)),
  };
}
