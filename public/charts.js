import { el } from './common.js';

const svg = (tag, props = {}, ...kids) => { const n = document.createElementNS('http://www.w3.org/2000/svg', tag); for (const [k, v] of Object.entries(props)) n.setAttribute(k, v); n.append(...kids); return n; };

/** Round numbers that cover low to high, about `n` of them. */
export function ticks(low, high, n = 5) {
  const rough = (high - low || 1) / n, size = 10 ** Math.floor(Math.log10(rough)), step = [1, 2, 5, 10].find((s) => s * size >= rough) * size, out = [];
  for (let i = Math.floor(low / step); ; i++) { out.push(Number((i * step).toPrecision(12))); if (i * step >= high) return out; }
}

/**
 * Draws a chart at its real width, again whenever that changes, and shows a note for the nearest item under the pointer or chosen with
 * the arrow keys. `draw(width)` returns { height, label, parts, xs, mark(i), note(i) }; `pick(i)` runs on a click or Enter.
 */
export function chart(box, draw, pick) {
  box.stop?.();
  const tip = el('div', { className: 'tip', hidden: true });
  let drawn, at = null, picture, marks;
  const clear = () => { at = null; tip.hidden = true; marks.replaceChildren(); };
  const show = (i) => {
    at = Math.max(0, Math.min(drawn.xs.length - 1, i)); marks.replaceChildren(...drawn.mark(at, svg)); tip.replaceChildren(...drawn.note(at)); tip.hidden = false;
    const w = tip.offsetWidth, x = drawn.xs[at]; tip.style.left = `${x + 14 + w > box.clientWidth ? Math.max(0, x - 14 - w) : x + 14}px`; tip.style.top = `${drawn.tipTop ?? 8}px`;
  };
  const paint = () => {
    drawn = draw(box.clientWidth, svg); marks = svg('g');
    picture = svg('svg', { width: box.clientWidth, height: drawn.height, role: 'img', tabindex: 0, 'aria-label': drawn.label }, ...drawn.parts, marks); box.replaceChildren(picture, tip); tip.hidden = true; at = null;
    const near = (e) => { const x = e.clientX - picture.getBoundingClientRect().left; return drawn.xs.reduce((best, v, i) => (Math.abs(v - x) < Math.abs(drawn.xs[best] - x) ? i : best), 0); };
    picture.addEventListener('pointermove', (e) => show(near(e))); picture.addEventListener('pointerdown', (e) => show(near(e)));
    picture.addEventListener('pointerleave', clear); picture.addEventListener('blur', clear);
    if (pick) picture.addEventListener('click', (e) => pick(near(e)));
    picture.addEventListener('keydown', (e) => {
      const go = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
      if (go) { e.preventDefault(); show(at === null ? (go > 0 ? 0 : drawn.xs.length - 1) : at + go); } else if (e.key === 'Escape') clear(); else if (e.key === 'Enter' && pick && at !== null) pick(at);
    });
  };
  let width = 0;
  const seen = new ResizeObserver(() => { if (box.clientWidth && box.clientWidth !== width) { width = box.clientWidth; paint(); } });
  seen.observe(box); box.stop = () => seen.disconnect();
}
