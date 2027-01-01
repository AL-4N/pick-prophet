// Small building blocks shared by the page.
import { pretty } from './src/data.mjs';

export function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === null || v === undefined || v === false) continue;
    if (k === 'on') for (const [e, f] of Object.entries(v)) el.addEventListener(e, f);
    else if (k === 'class') el.className = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...kids.flat().filter((x) => x !== null && x !== undefined && x !== false));
  return el;
}
export const button = (kids, act, cls = '', extra = {}) => h('button', { type: 'button', class: cls, on: { click: act }, ...extra }, kids);
export const pts = (x) => { const r = Math.abs(x) < 0.05 ? 0 : x; return `${r < 0 ? '−' : '+'}${Math.abs(r).toFixed(1)}`; };

// A bar that grows right from the middle for a plus and left for a minus. The number is always next to it.
export function bar(value, max = 6) {
  const fill = h('span'), el = h('span', { class: `bar ${value < 0 ? 'minus' : ''}`, 'aria-hidden': 'true' }, fill);
  fill.style.width = `${Math.min(50, (Math.abs(value) / max) * 50)}%`;
  return el;
}

// The name is always written next to the picture or given as a label, so the picture itself is silent unless told otherwise.
export function face(slug, { size = 44, label = false, lazy = false } = {}) {
  const img = h('img', { class: 'face', src: `/img/brawlers/${slug}.png`, width: size, height: size, alt: label ? pretty(slug) : '', title: label ? pretty(slug) : null, loading: lazy ? 'lazy' : null, draggable: 'false' });
  img.addEventListener('error', () => {
    const el = h('span', { class: 'face blank', role: label ? 'img' : null, 'aria-label': label ? pretty(slug) : null, 'aria-hidden': label ? null : 'true' }, pretty(slug)[0]);
    el.style.setProperty('--size', `${size}px`);
    img.replaceWith(el);
  });
  return img;
}
export function mapPicture(slug, cls = '') {
  const img = h('img', { class: `mappic ${cls}`, src: `/img/maps/${slug}.png`, width: 690, height: 1050, alt: '', draggable: 'false' });
  img.addEventListener('error', () => img.remove());
  return img;
}

export const store = {
  get(k, or) { try { return JSON.parse(localStorage.getItem(k)) ?? or; } catch { return or; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode: just don't remember */ } },
};
