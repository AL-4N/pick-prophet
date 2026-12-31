import { stats, traits, mapTraits, brawlers, pretty } from './src/data.mjs';
import { suggest, suggestBans, compare, turn, versus, ORDER } from './src/engine.mjs';
import { findBrawler } from './src/names.mjs';
import { h, button, pts, face, mapPicture, store } from './ui.mjs';
import { toHash, fromHash } from './share.mjs';
import { upsert, setResult, record, clean, CLEAR } from './history.mjs';

const $ = (id) => document.getElementById(id);
const app = $('app');
const MODES = ['gem-grab', 'brawl-ball', 'heist', 'bounty', 'hot-zone', 'knockout'];
const ROLES = [['damage', 'Damage'], ['tank', 'Tanks'], ['assassin', 'Assassins'], ['marksman', 'Marksmen'], ['controller', 'Controllers'], ['support', 'Supports'], ['artillery', 'Throwers']];
const MAX_BANS = 6;
const ENOUGH = 500; // fewer games than this on one map is mostly luck, so leave it off the map's list
const touch = matchMedia('(pointer: coarse)').matches;
const known = { maps: Object.keys(stats.maps), brawlers };
const byName = (a, b) => pretty(a).localeCompare(pretty(b));

// ---------- state ----------
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const fresh = () => ({ id: newId(), phase: 'map', map: null, side: 'first', bans: [], allies: [], enemies: [] });
function restore(d) {
  const ok = d && d.map && fromHash(toHash({ side: 'first', bans: [], allies: [], enemies: [], ...d }), known);
  return ok ? { ...ok, id: typeof d.id === 'string' ? d.id : newId(), shared: d.shared === true, phase: d.phase === 'bans' && !ok.allies.length && !ok.enemies.length ? 'bans' : 'picks' } : null;
}
let draft = fresh();
try { draft = restore(store.get('draft', null)) ?? draft; } catch { /* unreadable: start clean */ }
let past = [];
let rank = store.get('rank', '');
if (!Object.hasOwn(stats.ranks, rank)) rank = '';
let owned = new Set([store.get('owned', [])].flat().filter((b) => brawlers.includes(b)));
let history = clean(store.get('history', []), known);
let role = null;
let showMore = false;

const engineState = () => ({ ...draft, rank: rank || null, owned: owned.size ? owned : null });
function put(next) {
  draft = next; showMore = false;
  store.set('draft', draft);
  render();
  if (innerWidth < 832) scrollTo(0, 0); // stacked layout: bring the board and next step back into view
}
function change(edit) { const next = structuredClone(draft); edit(next); past.push(draft); put(next); }
const undo = () => { if (past.length) put(past.pop()); };
const newDraft = (map = null) => change((d) => Object.assign(d, fresh(), { shared: false }, map ? { map, phase: 'bans' } : {}));

const taken = () => new Set([...draft.bans, ...draft.allies, ...draft.enemies]);
function take(slug) {
  if (taken().has(slug)) return;
  if (draft.phase === 'bans') { if (draft.bans.length < MAX_BANS) change((d) => d.bans.push(slug)); return; }
  const t = turn(draft);
  if (t.done) return;
  change((d) => (t.mine ? d.allies : d.enemies).push(slug));
  // Saved here and not while drawing the page, so "Delete all drafts" doesn't bring the current one back.
  // A draft someone shared with you only joins your history if you give it a result.
  if (turn(draft).done && !draft.shared) { saveHistory(upsert(history, entryFor(draft))); }
}
const entryFor = (d) => ({ id: d.id, at: history.find((x) => x.id === d.id)?.at ?? Date.now(), map: d.map, side: d.side, allies: d.allies, enemies: d.enemies, edge: +compare(engineState()).edge.toFixed(1) });
function saveHistory(list) { history = list; store.set('history', history); $('history-open').hidden = !history.length; }

function toast(text) {
  const t = $('toast');
  t.textContent = text; t.classList.add('on');
  clearTimeout(toast.timer); toast.timer = setTimeout(() => t.classList.remove('on'), 2600);
}
async function share() {
  const url = `${location.origin}/${toHash(draft)}`;
  if (touch && navigator.share) { try { await navigator.share({ title: `Draft on ${pretty(draft.map)}`, url }); } catch { /* closed the share sheet */ } return; }
  try { await navigator.clipboard.writeText(url); toast('Link copied'); } catch { openSheet('Copy this link', h('input', { class: 'copy', value: url, readonly: true, 'aria-label': 'Draft link', on: { focus: (e) => e.target.select() } })); }
}

// ---------- pop-up sheet ----------
function openSheet(title, ...body) {
  $('sheet-title').textContent = title;
  $('sheet-body').replaceChildren(...body.flat().filter(Boolean));
  if (!$('sheet').open) $('sheet').showModal();
  $('sheet').scrollTop = 0;
}
function mapSheet(map) {
  const top = Object.entries(stats.maps[map].top).filter(([, s]) => s.games >= ENOUGH).sort((a, b) => b[1].wr - a[1].wr);
  openSheet(pretty(map), h('div', { class: 'mapsheet' }, mapPicture(map),
    h('div', {}, h('p', {}, `${pretty(stats.maps[map].mode)}${mapTraits[map].tip ? `: ${mapTraits[map].tip}` : ''}`),
      h('h3', {}, `Highest win rates here (${ENOUGH}+ games)`),
      h('ol', { class: 'tops' }, top.map(([b, s]) => h('li', {}, face(b, { size: 36 }), h('span', { class: 'who' }, pretty(b)), h('span', { class: 'score' }, `${s.wr.toFixed(1)}%`), h('span', { class: 'gist' }, `${s.games.toLocaleString('en-US')} games`)))))));
}
function historySheet() {
  const r = record(history);
  const line = (label, c) => (c.played ? h('div', {}, h('dt', {}, label), h('dd', {}, `${c.won} won, ${c.lost} lost`)) : null);
  const setting = (id, res) => { saveHistory(setResult(history, id, res)); historySheet(); render(); };
  openSheet('Your drafts',
    !history.length ? h('p', {}, 'Finished drafts show up here. Mark each one won or lost and you can see how often a better draft really wins for you.') : null,
    r.all.played ? h('dl', { class: 'record' }, line('Overall', r.all), line('When your draft looked better', r.ahead), line('When theirs looked better', r.behind)) : null,
    h('ul', { class: 'past' }, history.map((x) => h('li', {},
      h('div', { class: 'past-head' }, h('strong', {}, pretty(x.map)), h('span', { class: 'gist' }, new Date(x.at).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })), h('span', { class: 'score' }, pts(x.edge))),
      h('div', { class: 'past-teams' }, h('span', { class: 'team us' }, x.allies.map((b) => face(b, { size: 36, label: true, lazy: true }))), h('span', {}, 'vs'), h('span', { class: 'team them' }, x.enemies.map((b) => face(b, { size: 36, label: true, lazy: true })))),
      resultButtons(x, setting)))),
    history.length ? button('Delete all drafts', () => { if (confirm('Delete every saved draft and result? This can\'t be undone.')) { saveHistory([]); historySheet(); render(); } }, 'quiet') : null);
}
const resultButtons = (x, act) => h('div', { class: 'result', role: 'group', 'aria-label': `Result on ${pretty(x.map)}` },
  button('Won', () => act(x.id, 'won'), `quiet ${x.result === 'won' ? 'won' : ''}`, { 'aria-pressed': String(x.result === 'won') }),
  button('Lost', () => act(x.id, 'lost'), `quiet ${x.result === 'lost' ? 'lost' : ''}`, { 'aria-pressed': String(x.result === 'lost') }));

// ---------- pieces ----------
function mapScreen() {
  return h('section', { class: 'maps' },
    h('div', { class: 'maps-head' }, h('h2', {}, 'Which map is it?'), past.length ? button('Back to last draft', undo, 'quiet') : null),
    h('div', { class: 'modes' }, MODES.map((mode) => h('div', { class: 'mode' },
      h('h3', {}, pretty(mode)),
      known.maps.filter((m) => stats.maps[m].mode === mode).sort().map((m) =>
        button([mapPicture(m), h('span', {}, pretty(m))], () => change((d) => { d.map = m; d.phase = 'bans'; }), 'map'))))));
}

function board() {
  const t = turn(draft), banning = draft.phase === 'bans';
  const mood = banning || t.done ? 'neutral' : t.mine ? 'mine' : 'theirs';
  const n = draft.allies.length + draft.enemies.length;
  const title = banning ? 'Enter the bans' : t.done ? 'Draft finished'
    : t.mine ? (t.streak === 2 ? 'Your team picks two' : 'Your team picks') : (t.streak === 2 ? 'They pick two' : 'They pick');
  const slots = ORDER.map((who, i) => {
    const mine = (who === 'F') === (draft.side === 'first');
    const slug = (mine ? draft.allies : draft.enemies)[ORDER.slice(0, i).filter((x) => x === who).length];
    const now = !banning && i === n;
    return h('li', { class: `slot ${mine ? 'us' : 'them'}${slug ? ' full' : ''}${now ? ' now' : ''}`, 'data-at': i + 1, 'aria-current': now ? 'step' : null },
      h('span', { class: 'sr' }, `Pick ${i + 1}, ${mine ? 'your team' : 'their team'}: `), slug ? [face(slug), h('span', {}, pretty(slug))] : String(i + 1));
  });
  return h('section', { class: `board ${mood}`, 'aria-label': 'Draft board' },
    h('div', { class: 'board-in' },
      button(mapPicture(draft.map), () => mapSheet(draft.map), 'minimap', { 'aria-label': `See ${pretty(draft.map)} and who wins there` }),
      h('div', { class: 'say' },
        h('h2', { 'aria-live': 'polite' }, title),
        h('p', {}, `${pretty(draft.map)}, ${pretty(stats.maps[draft.map].mode)}${mapTraits[draft.map].tip ? `: ${mapTraits[draft.map].tip}` : ''}`)),
      h('div', { class: 'tools' },
        past.length ? button('Undo', undo, 'ghost') : null,
        n ? button('Share', share, 'ghost') : null,
        button('New draft', () => newDraft(), 'ghost')),
      banning ? banTray() : h('div', { class: 'track' },
        h('span', { class: 'team us' }, 'You'), h('span', { class: 'team them' }, 'Them'), h('ol', { class: 'slots' }, slots)),
      !banning && draft.bans.length ? h('p', { class: 'banned' }, 'Banned ', draft.bans.map((b) => face(b, { size: 32, label: true }))) : null));
}

function banTray() {
  const side = (v, text) => h('label', { class: 'side' },
    h('input', { type: 'radio', name: 'side', value: v, checked: draft.side === v, on: { change: () => { draft.side = v; store.set('draft', draft); } } }), h('span', {}, text));
  return h('div', { class: 'ban-tray' },
    h('ul', { class: 'bans' }, Array.from({ length: MAX_BANS }, (_, i) => {
      const b = draft.bans[i];
      return h('li', { class: b ? 'full' : '' }, b ? button([face(b), h('span', {}, pretty(b))], () => change((d) => d.bans.splice(i, 1)), '', { 'aria-label': `Remove ban on ${pretty(b)}` }) : null);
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
// Published best and worst matchups, minus anyone who can't be on the other team any more.
function matchupFaces(slug) {
  const gone = new Set([...draft.bans, ...draft.allies]);
  const row = (label, list, cls) => { const l = Object.keys(list ?? {}).filter((b) => !gone.has(b)).slice(0, 5); return l.length ? h('div', { class: cls }, h('span', {}, label), l.map((b) => face(b, { size: 32, label: true, lazy: true }))) : null; };
  const b = stats.brawlers[slug];
  return h('div', { class: 'vs' }, row('Beats', b?.strong, 'beats'), row('Loses to', b?.weak, 'loses'));
}

function suggestions() {
  const { picks, pair, ranked } = suggest(engineState(), showMore ? 15 : 5);
  if (!picks.length) return h('section', { class: 'suggest' }, h('h2', {}, 'None of your brawlers are left'), h('p', {}, 'Add more under My brawlers, or untick all to see everyone.'));
  const [best, ...rest] = picks;
  const parts = [['Map', best.parts.strength], ['Counters', best.parts.counter], ['Team-mates', best.parts.synergy + best.parts.team], ['Risk', best.parts.risk]];
  return h('section', { class: 'suggest' },
    h('article', { class: 'best' },
      h('div', { class: 'best-head' }, face(best.slug, { size: 96 }), h('h2', {}, best.name), h('span', { class: 'score' }, h('span', { class: 'sr' }, 'Score '), pts(best.total))),
      reasonList(best.reasons),
      button(`Pick ${best.name}`, () => take(best.slug), 'solid'),
      matchupFaces(best.slug),
      h('dl', { class: 'parts' }, parts.map(([k, v]) => h('div', {}, h('dt', {}, k), h('dd', {}, pts(v)))))),
    pair ? h('p', { class: 'pair' }, 'Best two together ', pair.picks.map((b) => face(b, { size: 36 })), h('strong', {}, pair.picks.map(pretty).join(' and '))) : null,
    rest.length ? h('h3', {}, 'Also good') : null,
    h('ul', { class: 'others' }, rest.map((p) => h('li', {},
      h('details', {},
        h('summary', {}, face(p.slug), h('span', { class: 'who' }, p.name), h('span', { class: 'gist' }, p.reasons[0]), h('span', { class: 'score' }, pts(p.total))),
        reasonList(p.reasons), matchupFaces(p.slug)),
      button('Pick', () => take(p.slug), 'quiet', { 'aria-label': `Pick ${p.name}` })))),
    ranked.length > 5 ? button(showMore ? 'Show fewer' : 'Show 10 more', () => { showMore = !showMore; render(); }, 'quiet more') : null);
}

function banIdeas() {
  return h('section', { class: 'suggest' },
    h('h2', { class: 'plain' }, 'Worth banning here'),
    h('ul', { class: 'others' }, suggestBans(engineState()).map((b) => h('li', {},
      h('div', { class: 'row' }, face(b.slug), h('span', { class: 'who' }, b.name),
        h('span', { class: 'gist' }, `${b.str.top ? `Wins ${b.str.top.wr.toFixed(1)}% on this map` : 'Strong in this mode'}, banned in ${b.str.ban.toFixed(0)}% of drafts`)),
      button('Ban', () => take(b.slug), 'quiet', { 'aria-label': `Ban ${b.name}`, disabled: draft.bans.length >= MAX_BANS })))));
}

// The same engine run from their side of the draft.
function theirIdeas() {
  const flipped = { ...draft, side: draft.side === 'first' ? 'second' : 'first', allies: draft.enemies, enemies: draft.allies, rank: rank || null, owned: null };
  return h('section', { class: 'likely' },
    h('h2', { class: 'plain' }, 'Their best picks right now'),
    h('ul', {}, suggest(flipped, 6).picks.map((p) => h('li', {}, button([face(p.slug, { size: 56 }), h('span', {}, p.name)], () => take(p.slug), 'tile', { 'aria-label': `They picked ${p.name}`, title: p.reasons[0] })))));
}

function picker() {
  const banning = draft.phase === 'bans', t = turn(draft);
  const gone = taken();
  const free = brawlers.filter((b) => !gone.has(b)).sort(byName);
  const full = banning && draft.bans.length >= MAX_BANS;
  const grid = h('div', { class: 'grid' });
  const note = h('p', { class: 'note', role: 'status' });
  const squash = (s) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
  // Typing searches everyone; the class buttons only narrow the list when nothing is typed.
  const matches = (q) => {
    const k = squash(q);
    if (!k) return role ? free.filter((b) => traits[b].role === role) : free;
    const starts = free.filter((b) => squash(pretty(b)).startsWith(k));
    const list = [...starts, ...free.filter((b) => !starts.includes(b) && squash(pretty(b)).includes(k))];
    const hit = findBrawler(q).slug; // nicknames and typos
    return hit && free.includes(hit) ? [hit, ...list.filter((b) => b !== hit)] : list;
  };
  const draw = () => {
    const q = input.value.trim(), list = matches(q);
    grid.replaceChildren(...list.map((b, i) => button([face(b, { size: 48, lazy: i > 30 }), h('span', {}, pretty(b))], () => take(b), `tile${q && !i ? ' first' : ''}`, { disabled: full })));
    const hit = findBrawler(q).slug;
    note.textContent = list.length ? (q && !touch ? `Enter takes ${pretty(list[0])}` : '') : hit && gone.has(hit) ? `${pretty(hit)} is already banned or picked` : `No brawler matches "${q}"`;
  };
  const input = h('input', { type: 'search', id: 'find', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', enterkeyhint: 'done', placeholder: 'Type a few letters', disabled: full,
    on: { input: draw, keydown: (e) => { if (e.key !== 'Enter' || e.isComposing) return; e.preventDefault(); const l = matches(input.value.trim()); if (input.value.trim() && l.length) take(l[0]); } } });
  const roles = h('div', { class: 'roles', role: 'group', 'aria-label': 'Show one class' }, ROLES.map(([k, label]) => button(label, (e) => {
    role = role === k ? null : k;
    for (const b of roles.children) b.setAttribute('aria-pressed', 'false');
    e.currentTarget.setAttribute('aria-pressed', String(role === k));
    input.value = ''; draw();
  }, 'role', { 'aria-pressed': String(role === k), disabled: full })));
  draw();
  const label = full ? 'All six bans are in' : banning ? 'Add a ban' : t.mine ? 'Picked someone else?' : 'Who did they pick?';
  return h('section', { class: 'picker' }, h('label', { for: 'find' }, label), input, note, roles, grid);
}

function finish() {
  const c = compare(engineState());
  const entry = entryFor(draft);
  const mark = (id, res) => { saveHistory(setResult(upsert(history, entry), id, res)); render(); };
  const saved = history.find((x) => x.id === draft.id) ?? { ...entry, result: null };
  const verdict = Math.abs(c.edge) < CLEAR ? 'This draft is about even' : c.edge > 0 ? 'Your draft looks better' : 'Their draft looks better';
  return h('section', { class: 'finish' },
    h('h2', {}, verdict),
    h('p', {}, `Score ${pts(c.edge)}. That's a rough comparison, not a win chance.`),
    h('div', { class: 'outcome' }, h('h3', {}, 'How did the match go?'), resultButtons(saved, mark)),
    h('h3', { id: 'vs-title', class: 'vs-title' }, 'How each of yours does against each of theirs'),
    h('div', { class: 'scroll' }, h('table', { 'aria-labelledby': 'vs-title' },
      h('thead', {}, h('tr', {}, h('td', {}), draft.enemies.map((e) => h('th', { scope: 'col' }, face(e), h('span', {}, pretty(e)))))),
      h('tbody', {}, draft.allies.map((a) => h('tr', {}, h('th', { scope: 'row' }, face(a), h('span', {}, pretty(a))), draft.enemies.map((e) => {
        const d = versus(a, e, draft.map).d;
        return h('td', { class: d > 1 ? 'good' : d < -1 ? 'poor' : '' }, pts(d));
      })))))),
    h('div', { class: 'next' }, button('New draft', () => newDraft(), 'solid'), button('Same map again', () => newDraft(draft.map), 'quiet'), button('Share draft', share, 'quiet'), button('Your drafts', historySheet, 'quiet')));
}

// ---------- page ----------
function render() {
  $('history-open').hidden = !history.length;
  if (draft.phase === 'map') { app.replaceChildren(mapScreen()); return; }
  const t = turn(draft);
  if (draft.phase === 'picks' && t.done) { app.replaceChildren(board(), h('div', { class: 'work single' }, finish())); return; }
  const banning = draft.phase === 'bans', theirs = !banning && !t.mine;
  app.replaceChildren(board(), h('div', { class: `work ${theirs ? 'single' : ''} ${banning ? 'banning' : ''}` }, banning ? banIdeas() : t.mine ? suggestions() : theirIdeas(), picker()));
  if (!touch) $('find')?.focus({ preventScroll: true });
}

function openShared() {
  if (!location.hash) return;
  const d = fromHash(location.hash, known);
  window.history.replaceState(null, '', location.pathname);
  if (!d) { toast("That draft link doesn't work"); return; }
  if (draft.phase !== 'map') past.push(draft);
  put({ ...d, id: newId(), shared: true });
}

$('built').textContent = new Date(`${stats.built}T12:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
$('rank').value = rank;
$('rank').addEventListener('change', (e) => { rank = e.target.value; store.set('rank', rank); render(); });
$('history-open').addEventListener('click', historySheet);
addEventListener('hashchange', openShared);
addEventListener('keydown', (e) => {
  if (e.key.toLowerCase() !== 'z' || !(e.metaKey || e.ctrlKey) || e.shiftKey || document.querySelector('dialog[open]')) return;
  if (e.target.matches?.('input[type=search]') && e.target.value) return; // let it undo typing
  if (past.length) { e.preventDefault(); undo(); }
});
for (const d of document.querySelectorAll('dialog')) d.addEventListener('click', (e) => { if (e.target === d) d.close(); });

const roster = $('roster');
const boxes = () => [...roster.querySelectorAll('input')];
const ownLabel = () => { $('roster-open').textContent = owned.size ? `My brawlers (${owned.size})` : 'My brawlers'; };
$('roster-open').addEventListener('click', () => {
  $('roster-list').replaceChildren(...Object.keys(stats.overall).sort(byName).map((b) =>
    h('label', {}, h('input', { type: 'checkbox', value: b, checked: owned.has(b) }), face(b, { size: 40, lazy: true }), h('span', {}, pretty(b)))));
  roster.returnValue = '';
  roster.showModal();
});
$('roster-all').addEventListener('click', () => boxes().forEach((i) => { i.checked = true; }));
$('roster-clear').addEventListener('click', () => boxes().forEach((i) => { i.checked = false; }));
roster.addEventListener('close', () => {
  if (roster.returnValue !== 'save') return;
  owned = new Set(boxes().filter((i) => i.checked).map((i) => i.value));
  store.set('owned', [...owned]); ownLabel(); render();
});
ownLabel();
render();
openShared();
