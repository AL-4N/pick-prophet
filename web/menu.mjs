// Our own dropdown, with pictures and, for long lists, a box to search in. Works with touch, mouse and keyboard.
import { h } from './ui.mjs';

const GAP = 6, EDGE = 8; // space to the button, and to the side of the screen
const touch = matchMedia('(pointer: coarse)').matches;
const starts = (text, q) => text.toLowerCase().startsWith(q.toLowerCase());

// groups: [{ name, cls, list: [{ value, text, art, side }] }]. art and side are functions, so pictures are only made when they're shown.
// find: what the search box says, or null for none. match(text) gives the values that fit, best first.
// The element it returns has set(value), for when something else changes the choice.
export function menu({ id, label, value, groups, pick, find = null, match = null, head = null, cls = '' }) {
  const all = groups.flatMap((g) => g.list);
  const box = find && h('input', { type: 'search', class: 'menu-find', placeholder: find, role: 'combobox', 'aria-label': find, 'aria-expanded': 'true', 'aria-controls': `${id}-list`, 'aria-autocomplete': 'list', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', on: { input: () => fill() } });
  const list = h('div', { id: `${id}-list`, class: 'menu-list', role: 'listbox', 'aria-label': label, tabindex: -1 });
  const pop = h('div', { class: `menu-pop ${cls}`, popover: 'auto' }, box, head, list);
  const btn = h('button', { type: 'button', id, class: 'menu-btn', 'aria-haspopup': 'listbox', 'aria-expanded': 'false' });
  const el = h('span', { class: 'menu' }, btn, pop);
  let rows = [], at = -1, typed = '', typedAt = 0, wasOpen = false;

  const isOpen = () => pop.matches(':popover-open');
  const hide = () => { if (isOpen()) pop.hidePopover(); };
  el.set = (v) => {
    value = v;
    const o = all.find((x) => x.value === v) ?? all[0];
    btn.replaceChildren(...[o.art?.(), h('span', { class: 'menu-text' }, o.text)].filter(Boolean));
    btn.setAttribute('aria-label', `${label}: ${o.text}`);
  };
  const go = (i) => {
    rows[at]?.classList.remove('on');
    at = i;
    rows[at]?.classList.add('on'); rows[at]?.scrollIntoView({ block: 'nearest' });
    (box ?? list).setAttribute('aria-activedescendant', rows[at]?.id ?? '');
  };
  const choose = (o) => {
    hide();
    if (o.value === value) return;
    el.set(o.value); pick(o.value);
    if (!document.activeElement || document.activeElement === document.body) document.getElementById(id)?.focus({ preventScroll: true }); // the button may be a new one by now
  };
  function fill() {
    const q = box?.value.trim() ?? '', hits = q ? match(q) : null;
    rows = []; at = -1;
    const row = (o) => {
      const n = rows.length, r = h('div', { id: `${id}-${n}`, class: 'menu-row', role: 'option', 'aria-selected': String(o.value === value), on: { click: () => choose(o), pointermove: () => { if (at !== n) go(n); } } },
        o.art?.(), h('span', { class: 'menu-text' }, o.text), o.side ? h('span', { class: 'menu-side', 'aria-hidden': 'true' }, o.side()) : null);
      rows.push(r);
      return r;
    };
    // While searching, the best match comes first and the headings go.
    list.replaceChildren(...(hits ? hits.map((v) => all.find((o) => o.value === v)).filter(Boolean).map(row)
      : groups.map((g) => h('div', { role: 'group', class: `menu-group ${g.cls ?? ''}`, 'aria-label': g.name ?? null }, g.name ? h('p', { class: 'menu-name', 'aria-hidden': 'true' }, g.name) : null, g.list.map(row)))));
    if (!rows.length) list.append(h('p', { class: 'menu-none' }, `Nothing matches "${q}"`));
    go(hits ? (rows.length ? 0 : -1) : all.findIndex((o) => o.value === value));
  }
  // Under the button, or above it when there's more room there.
  function place() {
    if (!btn.isConnected || !isOpen()) { stop(); return; }
    const r = btn.getBoundingClientRect(), below = innerHeight - r.bottom - GAP - EDGE, above = r.top - GAP - EDGE;
    pop.style.minWidth = `${Math.min(r.width, innerWidth - 2 * EDGE)}px`; pop.style.maxHeight = '';
    const up = pop.offsetHeight > below && above > below;
    pop.style.maxHeight = `${Math.max(140, up ? above : below)}px`;
    pop.style.left = `${Math.max(EDGE, Math.min(r.left, innerWidth - pop.offsetWidth - EDGE))}px`;
    pop.style.top = `${up ? r.top - GAP - pop.offsetHeight : r.bottom + GAP}px`;
    pop.classList.toggle('up', up);
  }
  const stop = () => { removeEventListener('resize', place); document.removeEventListener('scroll', outside, true); };
  const outside = (e) => { if (!pop.contains(e.target)) place(); };
  function show() {
    if (box) box.value = '';
    pop.showPopover();
    fill(); place(); rows[at]?.scrollIntoView({ block: 'center' });
    addEventListener('resize', place); document.addEventListener('scroll', outside, true);
    (box && !touch ? box : list).focus({ preventScroll: true });
  }
  pop.addEventListener('toggle', (e) => { btn.setAttribute('aria-expanded', String(e.newState === 'open')); if (e.newState !== 'open') stop(); });
  // Pressing the button while it's open closes it on the way down, so don't open it again on the way up.
  btn.addEventListener('pointerdown', () => { wasOpen = isOpen(); });
  btn.addEventListener('click', () => { if (wasOpen || isOpen()) hide(); else show(); wasOpen = false; });
  btn.addEventListener('keydown', (e) => { if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); show(); } });
  pop.addEventListener('keydown', (e) => {
    e.stopPropagation(); // the page has its own keys
    if (e.isComposing || e.metaKey || e.ctrlKey || e.altKey) return;
    const last = rows.length - 1, to = { ArrowDown: Math.min(last, at + 1), ArrowUp: Math.max(0, at - 1), PageDown: Math.min(last, at + 8), PageUp: Math.max(0, at - 8), ...(box ? {} : { Home: 0, End: last }) }[e.key];
    if (to !== undefined) { e.preventDefault(); if (last >= 0) go(to); return; }
    if (e.key === 'Enter' || (e.key === ' ' && !box)) { e.preventDefault(); rows[at]?.click(); return; }
    if (e.key === 'Tab') { hide(); return; }
    if (e.key.length !== 1) return;
    if (box) { if (e.target !== box) box.focus(); return; }
    typed = Date.now() - typedAt < 700 ? typed + e.key : e.key; typedAt = Date.now();
    const hit = all.findIndex((o) => starts(o.text, typed));
    if (hit >= 0) go(hit);
  });
  el.set(value);

  if (typeof pop.showPopover === 'function') return el;
  // Phones stuck on iOS 16 can't show our list, so they get the browser's own.
  const plain = h('select', { id, 'aria-label': label, on: { change: () => { value = plain.value; pick(value); } } }, groups.map((g) => { const l = g.list.map((o) => h('option', { value: o.value }, o.text)); return g.name ? h('optgroup', { label: g.name }, l) : l; }));
  const old = h('span', { class: 'menu' }, plain);
  old.set = (v) => { value = v; plain.value = v; };
  old.set(value);
  return old;
}

// A button with a few actions behind it: [[text, act, class], ...].
export function more(items, cls = '') {
  const pop = h('div', { class: 'menu-pop more-pop', popover: 'auto' }, items.map(([text, act, c = '']) => h('button', { type: 'button', class: c, on: { click: () => { pop.hidePopover?.(); act(); } } }, text)));
  if (typeof pop.showPopover !== 'function') { pop.removeAttribute('popover'); pop.className = 'more-plain'; return pop; } // iOS 16: just show them
  const btn = h('button', { type: 'button', class: cls, 'aria-haspopup': 'true', 'aria-expanded': 'false' }, 'More');
  let wasOpen = false;
  pop.addEventListener('toggle', (e) => btn.setAttribute('aria-expanded', String(e.newState === 'open')));
  btn.addEventListener('pointerdown', () => { wasOpen = pop.matches(':popover-open'); });
  btn.addEventListener('click', () => {
    if (wasOpen || pop.matches(':popover-open')) { pop.hidePopover(); wasOpen = false; return; }
    pop.showPopover();
    const r = btn.getBoundingClientRect();
    pop.style.left = `${Math.max(EDGE, Math.min(r.right - pop.offsetWidth, innerWidth - pop.offsetWidth - EDGE))}px`; pop.style.top = `${r.bottom + GAP}px`;
    pop.querySelector('button').focus({ preventScroll: true });
  });
  return h('span', { class: 'menu' }, btn, pop);
}
