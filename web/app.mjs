import { stats, mapTraits, brawlers, pretty } from './src/data.mjs';
import { suggest, suggestBans, compare, turn, versus, ORDER } from './src/engine.mjs';
import { findBrawler } from './src/names.mjs';

const $ = (id) => document.getElementById(id);
const app = $('app');
const MODES = ['gem-grab', 'brawl-ball', 'heist', 'bounty', 'hot-zone', 'knockout'];
const MAX_BANS = 6;
const touch = matchMedia('(pointer: coarse)').matches;

// ---------- small helpers ----------
function h(tag, props = {}, ...kids) {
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
const button = (text, act, cls = '', extra = {}) => h('button', { type: 'button', class: cls, on: { click: act }, ...extra }, text);
const pts = (x) => { const r = Math.abs(x) < 0.05 ? 0 : x; return `${r < 0 ? '−' : '+'}${Math.abs(r).toFixed(1)}`; };
const store = {
  get(k, or) { try { return JSON.parse(localStorage.getItem(k)) ?? or; } catch { return or; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode: just don't remember */ } },
};

// ---------- state ----------
const fresh = () => ({ phase: 'map', map: null, side: 'first', bans: [], allies: [], enemies: [] });
const real = (list) => Array.isArray(list) && list.every((b) => brawlers.includes(b));
const saved = store.get('draft', null);
let draft = saved && stats.maps[saved.map] && ['bans', 'picks'].includes(saved.phase) && [saved.bans, saved.allies, saved.enemies].every(real) ? saved : fresh();
let past = [];
let rank = store.get('rank', '');
if (!stats.ranks[rank]) rank = '';
let owned = new Set(store.get('owned', []).filter((b) => brawlers.includes(b)));

const engineState = () => ({ ...draft, rank: rank || null, owned: owned.size ? owned : null });
function change(edit) {
  past.push(structuredClone(draft));
  edit(draft);
  store.set('draft', draft);
  render();
  if (innerWidth < 832) scrollTo(0, 0); // stacked layout: bring the board and next step back into view
}
function undo() {
  if (!past.length) return;
  draft = past.pop();
  store.set('draft', draft);
  render();
}
function reset() { past = []; draft = fresh(); store.set('draft', draft); render(); scrollTo(0, 0); }

const taken = () => new Set([...draft.bans, ...draft.allies, ...draft.enemies]);
function take(slug) {
  if (taken().has(slug)) return;
  if (draft.phase === 'bans') { if (draft.bans.length < MAX_BANS) change((d) => d.bans.push(slug)); return; }
  const t = turn(draft);
  if (!t.done) change((d) => (t.mine ? d.allies : d.enemies).push(slug));
}

// ---------- pieces ----------
function mapScreen() {
  return h('section', { class: 'maps' },
    h('h2', {}, 'Which map is it?'),
    h('div', { class: 'modes' }, MODES.map((mode) => h('div', { class: 'mode' },
      h('h3', {}, pretty(mode)),
      Object.keys(stats.maps).filter((m) => stats.maps[m].mode === mode).sort().map((m) =>
        button(pretty(m), () => change((d) => { d.map = m; d.phase = 'bans'; }), 'map'))))));
}

function board() {
  const t = turn(draft), banning = draft.phase === 'bans';
  const mood = banning ? 'neutral' : t.done ? 'neutral' : t.mine ? 'mine' : 'theirs';
  const n = draft.allies.length + draft.enemies.length;
  const title = banning ? 'Enter the bans' : t.done ? 'Draft finished'
    : t.mine ? (t.streak === 2 ? 'Your team picks two' : 'Your team picks') : (t.streak === 2 ? 'They pick two' : 'They pick');
  const tip = mapTraits[draft.map].tip;
  const slots = ORDER.map((who, i) => {
    const mine = (who === 'F') === (draft.side === 'first');
    const list = mine ? draft.allies : draft.enemies;
    const slug = list[ORDER.slice(0, i).filter((x) => x === who).length];
    const now = !banning && i === n;
    return h('li', { class: `slot ${mine ? 'us' : 'them'}${slug ? ' full' : ''}${now ? ' now' : ''}`, style: null, 'data-at': i + 1, 'aria-current': now ? 'step' : null },
      h('span', { class: 'sr' }, `Pick ${i + 1}, ${mine ? 'your team' : 'their team'}: `), slug ? pretty(slug) : String(i + 1));
  });
  return h('section', { class: `board ${mood}`, 'aria-label': 'Draft board' },
    h('div', { class: 'board-in' },
      h('div', { class: 'say' },
        h('h2', { 'aria-live': 'polite' }, title),
        h('p', {}, `${pretty(draft.map)}, ${pretty(stats.maps[draft.map].mode)}${tip ? `: ${tip}` : ''}`)),
      h('div', { class: 'tools' },
        past.length ? button('Undo', undo, 'ghost') : null,
        button('New draft', reset, 'ghost')),
      banning ? banTray() : h('div', { class: 'track' },
        h('span', { class: 'team us' }, 'You'), h('span', { class: 'team them' }, 'Them'), h('ol', { class: 'slots' }, slots)),
      !banning && draft.bans.length ? h('p', { class: 'banned' }, `Banned: ${draft.bans.map(pretty).join(', ')}`) : null));
}

function banTray() {
  const side = (v, text) => h('label', { class: 'side' },
    h('input', { type: 'radio', name: 'side', value: v, checked: draft.side === v, on: { change: () => { draft.side = v; store.set('draft', draft); } } }), h('span', {}, text));
  return h('div', { class: 'ban-tray' },
    h('ul', { class: 'bans' }, Array.from({ length: MAX_BANS }, (_, i) => {
      const b = draft.bans[i];
      return h('li', { class: b ? 'full' : '' }, b ? button(pretty(b), () => change((d) => d.bans.splice(i, 1)), '', { 'aria-label': `Remove ban on ${pretty(b)}` }) : '');
    })),
    h('fieldset', {}, h('legend', { class: 'sr' }, 'Who picks first?'), side('first', 'We pick first'), side('second', 'They pick first')),
    button(draft.bans.length ? 'Start picks' : 'Start without bans', () => change((d) => { d.phase = 'picks'; }), 'go'));
}

function reasonList(reasons) {
  return h('ul', { class: 'why' }, reasons.map((r) => {
    const m = r.match(/^(Warning|Risk): (.*)$/s);
    return m ? h('li', { class: 'bad' }, h('strong', {}, m[1]), ` ${m[2][0].toUpperCase()}${m[2].slice(1)}`) : h('li', {}, r);
  }));
}

function suggestions() {
  const s = engineState();
  const { picks, pair } = suggest(s);
  if (!picks.length) return h('section', { class: 'suggest' }, h('h2', {}, 'None of your brawlers are left'), h('p', {}, 'Add more under My brawlers, or untick all to see everyone.'));
  const [best, ...rest] = picks;
  const parts = [['Map', best.parts.strength], ['Counters', best.parts.counter], ['Team-mates', best.parts.synergy + best.parts.team], ['Risk', best.parts.risk]];
  return h('section', { class: 'suggest' },
    h('article', { class: 'best' },
      h('div', { class: 'best-head' }, h('h2', {}, best.name), h('span', { class: 'score' }, h('span', { class: 'sr' }, 'Score '), pts(best.total))),
      reasonList(best.reasons),
      h('dl', { class: 'parts' }, parts.map(([k, v]) => h('div', {}, h('dt', {}, k), h('dd', {}, pts(v))))),
      button(`Pick ${best.name}`, () => take(best.slug), 'solid')),
    pair ? h('p', { class: 'pair' }, 'Best two together: ', h('strong', {}, pair.picks.map(pretty).join(' and '))) : null,
    h('h3', {}, 'Also good'),
    h('ul', { class: 'others' }, rest.map((p) => h('li', {},
      h('details', {},
        h('summary', {}, h('span', { class: 'who' }, p.name), h('span', { class: 'gist' }, p.reasons[0]), h('span', { class: 'score' }, pts(p.total))),
        reasonList(p.reasons)),
      button('Pick', () => take(p.slug), 'quiet', { 'aria-label': `Pick ${p.name}` })))));
}

function banIdeas() {
  return h('section', { class: 'suggest' },
    h('h2', { class: 'plain' }, 'Worth banning here'),
    h('ul', { class: 'others' }, suggestBans(engineState()).map((b) => h('li', {},
      h('div', { class: 'row' }, h('span', { class: 'who' }, b.name),
        h('span', { class: 'gist' }, `${b.str.top ? `Wins ${b.str.top.wr.toFixed(1)}% on this map` : 'Strong in this mode'}, banned in ${b.str.ban.toFixed(0)}% of drafts`)),
      button('Ban', () => take(b.slug), 'quiet', { 'aria-label': `Ban ${b.name}`, disabled: draft.bans.length >= MAX_BANS })))));
}

function picker() {
  const banning = draft.phase === 'bans', t = turn(draft);
  const free = brawlers.filter((b) => !taken().has(b)).sort((a, b) => pretty(a).localeCompare(pretty(b)));
  const full = banning && draft.bans.length >= MAX_BANS;
  const grid = h('div', { class: 'grid' });
  const note = h('p', { class: 'note', role: 'status' });
  const squash = (s) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
  const matches = (q) => {
    const k = squash(q);
    if (!k) return free;
    const starts = free.filter((b) => squash(pretty(b)).startsWith(k));
    const list = [...starts, ...free.filter((b) => !starts.includes(b) && squash(pretty(b)).includes(k))];
    const hit = findBrawler(q).slug; // nicknames and typos
    return hit && free.includes(hit) ? [hit, ...list.filter((b) => b !== hit)] : list;
  };
  const draw = (q = '') => {
    const list = matches(q);
    grid.replaceChildren(...list.map((b, i) => button(pretty(b), () => take(b), q && !i ? 'first' : '', { disabled: full })));
    note.textContent = list.length ? (q && !touch ? `Enter takes ${pretty(list[0])}` : '') : `No free brawler matches "${q}"`;
  };
  const input = h('input', { type: 'search', id: 'find', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', enterkeyhint: 'done', placeholder: 'Type a few letters', disabled: full,
    on: { input: (e) => draw(e.target.value), keydown: (e) => { if (e.key !== 'Enter') return; e.preventDefault(); const l = matches(input.value); if (input.value.trim() && l.length) take(l[0]); } } });
  draw();
  const label = full ? 'All six bans are in' : banning ? 'Add a ban' : t.mine ? 'Picked someone else?' : 'Who did they pick?';
  return h('section', { class: 'picker' }, h('label', { for: 'find' }, label), input, note, grid);
}

function finish() {
  const s = engineState(), c = compare(s);
  const verdict = Math.abs(c.edge) < 3 ? 'This draft is about even' : c.edge > 0 ? 'Your draft looks better' : 'Their draft looks better';
  return h('section', { class: 'finish' },
    h('h2', {}, verdict),
    h('p', {}, `Score ${pts(c.edge)}. That's a rough comparison, not a win chance.`),
    h('div', { class: 'scroll' }, h('table', {},
      h('caption', {}, 'How each of yours does against each of theirs'),
      h('thead', {}, h('tr', {}, h('td', {}), draft.enemies.map((e) => h('th', { scope: 'col' }, pretty(e))))),
      h('tbody', {}, draft.allies.map((a) => h('tr', {}, h('th', { scope: 'row' }, pretty(a)), draft.enemies.map((e) => {
        const d = versus(a, e, draft.map).d;
        return h('td', { class: d > 1 ? 'good' : d < -1 ? 'poor' : '' }, pts(d));
      })))))),
    button('New draft', reset, 'solid'));
}

// ---------- page ----------
function render() {
  if (draft.phase === 'map') { app.replaceChildren(mapScreen()); return; }
  const t = turn(draft);
  if (draft.phase === 'picks' && t.done) { app.replaceChildren(board(), h('div', { class: 'work single' }, finish())); return; }
  const banning = draft.phase === 'bans';
  const help = banning ? banIdeas() : t.mine ? suggestions() : null;
  // On their turn the only job is entering their pick, so the picker gets the page to itself.
  app.replaceChildren(board(), h('div', { class: `work ${help ? '' : 'single'} ${banning ? 'banning' : ''}` }, help, picker()));
  if (!touch) $('find')?.focus({ preventScroll: true });
}

$('built').textContent = new Date(`${stats.built}T12:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
$('rank').value = rank;
$('rank').addEventListener('change', (e) => { rank = e.target.value; store.set('rank', rank); render(); });

const roster = $('roster');
const ownLabel = () => { $('roster-open').textContent = owned.size ? `My brawlers (${owned.size})` : 'My brawlers'; };
$('roster-open').addEventListener('click', () => {
  $('roster-list').replaceChildren(...Object.keys(stats.overall).sort((a, b) => pretty(a).localeCompare(pretty(b))).map((b) =>
    h('label', {}, h('input', { type: 'checkbox', value: b, checked: owned.has(b) }), h('span', {}, pretty(b)))));
  roster.returnValue = '';
  roster.showModal();
});
$('roster-clear').addEventListener('click', () => roster.querySelectorAll('input').forEach((i) => { i.checked = false; }));
roster.addEventListener('close', () => {
  if (roster.returnValue !== 'save') return;
  owned = new Set([...roster.querySelectorAll('input:checked')].map((i) => i.value));
  store.set('owned', [...owned]); ownLabel(); render();
});
ownLabel();
render();
