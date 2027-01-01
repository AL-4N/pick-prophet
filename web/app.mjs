import { stats, traits, mapInfo, pastMaps, brawlers, pretty } from './src/data.mjs';
import { suggest, suggestBans, rankAll, scorePick, compare, prepare, turn, versus, seats, yours, ORDER } from './src/engine.mjs';
import { tiers, bestOf, bestMaps, bestTrios, review, flip, botPick, botBans, project, guard, swapSides, worthUpgrading, TELLING, CLOSE as NEAR } from './src/coach.mjs';
import { realMatchup } from './src/matchups.mjs';
import { explainPick, explainLead, explainGap, explainBan, explainChoice, theirReasons } from './src/explain.mjs';
import { helpTexts, freshness } from './src/help.mjs';
import { pack, unpack, join, cleanNotes, NOTE } from './backup.mjs';
import { cleanPerson, cleanFriends, nameOf, MAX_FRIENDS } from './people.mjs';
import { findBrawler, findMap, findSeveral } from './src/names.mjs';
import { h, button, pts, bar, face, mapPicture, store } from './ui.mjs';
import { menu } from './menu.mjs';
import { toHash, fromHash, toText } from './share.mjs';
import { nextJob, readFeed, alreadySent } from './feed.mjs';
import { upsert, setResult, record, breakdown, form, clean, CLEAR, KEEP } from './history.mjs';
import { cleanTag, readAccount, readBattles, mergeBattles, playable, personal, mains, comfort, tally, matches, notDeleted, applyMatches, cleanAccount, cleanBattles, RANKED_POWER } from './src/account.mjs';

const $ = (id) => document.getElementById(id);
const app = $('app');
const pool = Object.keys(stats.maps); // in Ranked right now
const MODES = [...new Set(['gem-grab', 'brawl-ball', 'heist', 'bounty', 'hot-zone', 'knockout', ...pool.map((m) => stats.maps[m].mode)])].filter((mode) => pool.some((m) => stats.maps[m].mode === mode));
const ROLES = [['damage', 'Damage'], ['tank', 'Tanks'], ['assassin', 'Assassins'], ['marksman', 'Marksmen'], ['controller', 'Controllers'], ['support', 'Supports'], ['artillery', 'Throwers']];
const ROLE_NAME = { damage: 'Damage', tank: 'Tank', assassin: 'Assassin', marksman: 'Marksman', controller: 'Controller', support: 'Support', artillery: 'Thrower' };
const RANKS = [['', 'All ranks'], ['diamond', 'Diamond or below'], ['mythic', 'Mythic'], ['legendary', 'Legendary'], ['masters', 'Masters or Pro']];
const MAX_BANS = 6;
const KEYS = 6; // number keys; no brawler name starts with 1 to 6
const ENOUGH = 500; // fewer games than this on one map is mostly luck, so leave it off the map's list
const touch = matchMedia('(pointer: coarse)').matches;
const known = { maps: [...pool, ...pastMaps], brawlers, ranks: Object.keys(stats.ranks) };
const HELP = helpTexts({ CLEAR });
const mineNow = () => yours(draft);
const squash = (s) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
const byName = (a, b) => pretty(a).localeCompare(pretty(b));
// Starts of names first, then anywhere in the name. A nickname or small typo goes to the top.
function search(q, from) {
  const k = squash(q), starts = from.filter((b) => squash(pretty(b)).startsWith(k));
  const list = [...starts, ...from.filter((b) => !starts.includes(b) && squash(pretty(b)).includes(k))], hit = findBrawler(q).slug;
  return hit && from.includes(hit) ? [hit, ...list.filter((b) => b !== hit)] : list;
}

// ---------- state ----------
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const fresh = () => ({ id: newId(), phase: 'map', map: null, side: 'first', seat: null, practice: false, hint: false, skip: [], bans: [], allies: [], enemies: [] });
function restore(d) {
  const ok = d && d.map && fromHash(toHash({ side: 'first', bans: [], allies: [], enemies: [], ...d }), known);
  return ok ? { ...ok, id: typeof d.id === 'string' ? d.id : newId(), shared: d.shared === true, practice: d.practice === true, hint: d.hint === true, skip: [d.skip ?? []].flat().filter((b) => brawlers.includes(b)), seat: seats(ok.side).includes(d.seat) ? d.seat : null, phase: d.phase === 'bans' && !ok.allies.length && !ok.enemies.length ? 'bans' : 'picks' } : null;
}
let draft = fresh();
try { draft = restore(store.get('draft', null)) ?? draft; } catch { /* unreadable: start clean */ }
let past = [], future = [];
// Who picks can be for: you, and friends whose accounts you saved. "using" is the friend's tag, or null for you.
const CHECKS = { cleanAccount, cleanBattles };
const PARTS = ['account', 'battles', 'owned', 'favs', 'rank'];
let self = cleanPerson(Object.fromEntries(PARTS.map((k) => [k, store.get(k, null)])), known, CHECKS);
let friends = cleanFriends(store.get('friends', []), known, CHECKS, self.account?.tag);
let using = friends.some((f) => f.account.tag === store.get('using', null)) ? store.get('using', null) : null;
let account, battles, owned, favs, rank, me; // of whoever picks are for now
function load(p) {
  ({ account, battles, rank } = p); owned = new Set(p.owned); favs = new Set(p.favs);
  me = account ? comfort(account, battles, friendName()) : null;
}
// Remembers changes to whoever picks are for now.
function savePerson() {
  const now = { account, battles, owned: [...owned], favs: [...favs], rank };
  if (using) { friends = friends.map((f) => (f.account.tag === using ? now : f)); store.set('friends', friends); return; }
  self = now;
  for (const k of PARTS) store.set(k, now[k]);
}
const friendName = () => (using ? nameOf(friends.find((f) => f.account.tag === using).account) : null);
const whose = (word = 'your') => (using ? `${friendName()}'s` : word);
load(friends.find((f) => f.account.tag === using) ?? self);
let history = clean(store.get('history', []), known);
let view = store.get('view', 'me') === 'all' ? 'all' : 'me'; // picks for that account, or in general
let sortBest = store.get('sort', 'name') === 'best';
let wantsMine = false; // chose "My account" before there was one
let notes = cleanNotes(store.get('notes', {}), known.maps);
let lastBans = [store.get('last-bans', [])].flat().filter((b) => brawlers.includes(b)).slice(0, MAX_BANS);
let sharing = store.get('sharing', true) !== false; // finished drafts go to everyone's list, without a name
let sent = Object.fromEntries(Object.entries(store.get('feed-sent', {})).filter(([k, v]) => typeof v?.what === 'string' && history.some((x) => x.pub === k))); // secret key -> what was sent, and its number in the list
let drop = [store.get('feed-drop', [])].flat().filter((k) => typeof k === 'string'); // keys still to take down
let feed = { list: [], at: 0 }; // the newest drafts from everyone
let gone = [store.get('history-gone', [])].flat().filter((g) => g && Array.isArray(g.allies) && Array.isArray(g.enemies)); // drafts you deleted
let role = null;
let practising = false; // choosing a map for a practice draft
let looking = false;   // tapping a brawler shows its info instead of picking it
let fixing = null; // { team, i } while swapping out a pick that was entered wrong
let ideas = [];    // what the number keys pick from
let showMore = false;

const hasMine = () => owned.size > 0 || !!me;
const isMine = () => view === 'me' && hasMine();
const forFriend = () => using !== null && isMine(); // trying out a friend's account
const engineState = (mine = isMine()) => ({ ...draft, rank: rank || null, skip: null, who: friendName(), ...personal(mine, owned, me) });
// Who bans should protect: your favourites, or your top brawlers if you haven't chosen any.
const protect = () => (hasMine() && !isMine() ? new Set() : favs.size ? favs : new Set(isMine() && account ? mains(account) : []));
function put(next) {
  draft = next; showMore = false; fixing = null; practising = false; looking = false;
  store.set('draft', draft);
  render();
  if (innerWidth < 832) scrollTo(0, 0); // stacked layout: bring the board and next step back into view
}
function change(edit) { const next = structuredClone(draft); edit(next); past.push(draft); future = []; put(next); }
function undo() {
  if (!past.length) return;
  let back = past.pop();
  // In practice, go back to your own last choice, not to a bot's.
  while (draft.practice && past.length && back.practice && back.phase === 'picks' && !(turn(back).mine && yours(back))) back = past.pop();
  if (back.id === draft.id && back.side === draft.side) back.seat = draft.seat; // undo picks, not which pick is yours
  future.push(draft); put(back);
}
function redo() {
  if (!future.length) return;
  const next = future.pop();
  if (next.id === draft.id && next.side === draft.side) next.seat = draft.seat;
  past.push(draft); put(next);
}
function setView(next) {
  if (next === 'me' && !hasMine()) { wantsMine = true; render(); openRoster("Connect your account, or tick the brawlers you can play, and picks will be made for you."); return; }
  view = next; store.set('view', view); showMore = false; render();
  toast(view === 'me' ? (using ? `Picks are now for ${friendName()}` : me ? 'Picks now use your brawlers and how well you play them' : 'Picks now use only your brawlers') : 'Picks now use every brawler, the same for everyone');
}
// Makes picks for someone else: a friend's tag, or null for you.
function switchTo(tag) {
  if (tag !== using) {
    savePerson(); ticket++; // a lookup still on its way was for the other account
    using = tag; store.set('using', using);
    load(friends.find((f) => f.account.tag === using) ?? self);
    rankMenu.set(rank); ownLabel();
  }
  setView('me');
  if (account && Date.now() - account.at > 10 * 60e3) sync();
}
function drawLens() {
  const lens = $('lens'), names = JSON.stringify(friends.map((f) => [f.account.tag, nameOf(f.account)]));
  if (lens.dataset.names !== names) { // only when the list changes, so the keyboard keeps its place
    lens.dataset.names = names;
    for (const l of lens.querySelectorAll('.friend')) l.remove();
    [...lens.querySelectorAll('label')].at(-1).after(...friends.map((f) => h('label', { class: 'friend' }, h('input', { type: 'radio', name: 'lens', value: f.account.tag }), h('span', { title: nameOf(f.account) }, h('b', {}, nameOf(f.account))))));
    lens.classList.toggle('many', friends.length > 0); $('friend-add').hidden = !friends.length;
  }
  $('lens-me').textContent = self.account || !self.owned.length ? 'My account' : 'My brawlers';
  for (const i of lens.querySelectorAll('input')) i.checked = i.value === (isMine() ? using ?? 'me' : 'all');
  // With many friends the row scrolls, so keep the chosen one in sight.
  const on = lens.querySelector(':checked').parentElement, left = on.offsetLeft, right = left + on.offsetWidth;
  if (left < lens.scrollLeft || right > lens.scrollLeft + lens.clientWidth) lens.scrollLeft = left - 24;
}
// The logo opens the map screen. "Back to last draft" there brings your draft back.
function goHome() {
  if (draft.phase === 'map') { practising = false; render(); } else newDraft();
  scrollTo(0, 0);
}
const newDraft = (map = null) => change((d) => Object.assign(d, fresh(), { shared: false }, map ? { map, phase: 'bans' } : {}));

// Ranked gives every player one ban. In practice you get one for your pick, or all three if you pick for the whole team, and the bots do the rest.
const maxBans = (d = draft) => (!d.practice ? MAX_BANS : d.seat === null ? 3 : 1);
const counts = () => !draft.shared && !draft.practice && (!forFriend() || history.some((x) => x.id === draft.id)); // does this draft belong in your history?
const botTurn = () => { const t = turn(draft); return draft.practice && draft.phase === 'picks' && !t.done && !(t.mine && mineNow()); };
function startPractice(map = pool[Math.floor(Math.random() * pool.length)]) {
  const side = Math.random() < 0.5 ? 'first' : 'second';
  change((d) => Object.assign(d, fresh(), { shared: false, practice: true, map, phase: 'bans', side, seat: seats(side)[Math.floor(Math.random() * 3)] }));
}
let botTimer;
function runBots() {
  clearTimeout(botTimer);
  if (!botTurn()) return;
  botTimer = setTimeout(() => {
    if (!botTurn()) return;
    const ours = turn(draft).mine;
    const slug = botPick({ ...(ours ? draft : flip(draft)), rank: rank || null });
    change((d) => (ours ? d.allies : d.enemies).push(slug));
  }, 700);
}

const taken = () => new Set([...draft.bans, ...draft.allies, ...draft.enemies]);
function take(slug) {
  if (taken().has(slug) || botTurn()) return;
  if (fixing) {
    const { team, i } = fixing;
    change((d) => { d[team][i] = slug; });
    if (turn(draft).done && counts()) saveDraft();
    return;
  }
  if (draft.phase === 'bans') { if (draft.bans.length < maxBans()) change((d) => d.bans.push(slug)); return; }
  const t = turn(draft);
  if (t.done) return;
  change((d) => (t.mine ? d.allies : d.enemies).push(slug));
  // Saved here and not while drawing the page, so "Delete all drafts" doesn't bring the current one back.
  // A draft someone shared with you only joins your history if you give it a result.
  if (turn(draft).done && counts()) saveDraft();
}
// Names typed with commas between them, all in one undo step.
function takeMany(slugs) {
  change((d) => {
    for (const b of slugs) {
      if ([...d.bans, ...d.allies, ...d.enemies].includes(b)) continue;
      if (d.phase === 'bans') { if (d.bans.length < maxBans()) d.bans.push(b); continue; }
      const t = turn(d);
      if (!t.done) (t.mine ? d.allies : d.enemies).push(b);
    }
  });
  if (draft.phase === 'picks' && turn(draft).done && counts()) saveDraft();
}
const entryFor = (d) => ({ id: d.id, at: history.find((x) => x.id === d.id)?.at ?? Date.now(), map: d.map, side: d.side, allies: d.allies, enemies: d.enemies, bans: d.bans, rank, edge: +compare(engineState()).edge.toFixed(1), me: forFriend() ? history.find((x) => x.id === d.id)?.me : d.allies[seats(d.side).indexOf(d.seat)] });
function saveHistory(list) { history = list; store.set('history', history); $('history-open').hidden = !history.length; publish(); }
// A finished draft goes into your history, and the first time also to everyone's drafts unless you turned that off.
function saveDraft() {
  const first = !history.some((x) => x.id === draft.id), pub = first && sharing ? crypto.randomUUID?.() : null;
  saveHistory(upsert(history, { ...entryFor(draft), ...(pub ? { pub } : {}) }));
  if (first) render(); // now it can say whether the draft is shared
  if (pub && !store.get('share-told', false)) { store.set('share-told', true); toast("Added to everyone's drafts, without your name"); }
}

// ---------- everyone's drafts ----------
function saveSent() { store.set('feed-sent', sent); store.set('feed-drop', drop); }
// Sends new and changed drafts and takes down removed ones. If you're offline it tries again the next time something changes or you come back.
async function publish() {
  if (publish.busy) return;
  publish.busy = true;
  try {
    for (let job; (job = nextJob({ history, sent, drop })); ) {
      const res = await fetch('/api/drafts', { method: job.method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(job.body), keepalive: true });
      if (!res.ok && res.status !== 400) break; // 400: it was refused for good, so don't keep asking
      const { id = null } = await res.json(), { key } = job.body;
      if (job.method === 'DELETE') { drop = drop.filter((k) => k !== key); delete sent[key]; } else sent[key] = { what: job.what, id };
      saveSent(); feed.at = 0;
    }
  } catch { /* offline */ }
  publish.busy = false;
}
// Call this before the drafts lose their key or leave your history.
function takeDown(list) {
  const keys = list.map((x) => x.pub).filter(Boolean), ids = keys.map((k) => sent[k]?.id);
  feed.list = feed.list.filter((x) => !ids.includes(x.id));
  drop = [...new Set([...drop, ...keys])];
  for (const k of keys) delete sent[k];
  saveSent();
}
const withoutKey = ({ pub, ...x }) => x;
function setSharing(on) {
  sharing = on; store.set('sharing', on);
  if (!on) { takeDown(history); saveHistory(history.map(withoutKey)); }
  toast(on ? 'Your next finished drafts will show up here' : 'Yours are taken down, and new ones stay on this device');
}
function shareOne(x, on) {
  if (!on) takeDown([x]);
  saveHistory(history.map((y) => (y.id !== x.id ? y : on ? { ...y, pub: crypto.randomUUID?.() } : withoutKey(y))));
  render();
}
async function loadFeed({ map = '', before = null } = {}) {
  const res = await fetch(`/api/drafts?${new URLSearchParams({ ...(map ? { map } : {}), ...(before ? { before } : {}) })}`);
  if (!res.ok) throw new Error('feed');
  const raw = await res.json();
  return { list: readFeed(raw, known), more: raw.more === true, last: raw.drafts.at(-1)?.id ?? null };
}
function feedRow(x) {
  const mine = Object.values(sent).some((s) => s.id === x.id);
  const from = [ago(x.at), x.rank && RANKS.find(([k]) => k === x.rank)?.[1], mine && 'yours'].filter(Boolean).join(', ');
  return h('li', {}, button([
    h('strong', {}, pretty(x.map)), x.result ? h('span', { class: `won-by ${x.result === 'won' ? 'us' : 'them'}` }, x.result === 'won' ? 'Blue won' : 'Red won') : null,
    h('span', { class: 'gist' }, from), teamsRow(x)], () => openTheirs(x), 'feed-card', { title: 'Open this draft' }));
}
function openTheirs(x) {
  $('sheet').close();
  if (draft.phase !== 'map') past.push(draft);
  future = [];
  put({ ...fresh(), phase: 'picks', map: x.map, side: x.side, bans: x.bans, allies: x.allies, enemies: x.enemies, shared: true });
  scrollTo(0, 0);
}
const shareBox = (after) => h('label', { class: 'share-box' }, h('input', { type: 'checkbox', checked: sharing, on: { change: (e) => { setSharing(e.target.checked); after(); } } }), h('span', {}, 'Show mine here, without my name'));
const FEED_SAYS = { empty: 'No drafts here yet. Finish one and it shows up.', failed: "Couldn't load the drafts.", loading: 'Loading' };
// The newest few on the map screen. It fills itself in, so a half-typed map name stays put.
function feedPreview() {
  const box = h('section', { class: 'home-tiers home-feed' });
  const draw = (state) => box.replaceChildren(
    h('div', { class: 'home-tiers-head' }, titled(h('h2', {}, "Everyone's drafts"), 'feed'), feed.list.length ? button('See all', () => feedSheet(), 'quiet') : ''),
    shareBox(() => draw(state)),
    feed.list.length ? h('ul', { class: 'feed' }, feed.list.slice(0, 4).map(feedRow)) : h('p', { class: 'note', role: 'status' }, FEED_SAYS[state]),
    state === 'failed' && !feed.list.length ? button('Try again', load, 'quiet') : '');
  const load = () => { draw('loading'); loadFeed().then((x) => { feed = { ...x, at: Date.now() }; draw('empty'); }, () => draw('failed')); };
  if (Date.now() - feed.at > 30e3) load(); else draw('empty');
  return box;
}
function feedSheet(map = '') {
  const pick = mapMenu({ id: 'feed-map', value: map, pick: (v) => feedSheet(v), first: { value: '', text: 'All maps' } });
  const body = h('div', {});
  let rows = [], last = null, more = false;
  const draw = (state) => body.replaceChildren(
    rows.length ? h('ul', { class: 'feed' }, rows.map(feedRow)) : '',
    !rows.length || state === 'failed' ? h('p', { class: 'note', role: 'status' }, map && state === 'empty' ? `No drafts on ${pretty(map)} yet.` : FEED_SAYS[state]) : '',
    state === 'failed' ? button('Try again', next, 'quiet') : more ? button('Show older', next, 'quiet') : '');
  const next = () => { if (!rows.length) draw('loading'); loadFeed({ map, before: last }).then((x) => { rows = [...rows, ...x.list]; last = x.last; more = x.more; draw('empty'); }, () => draw('failed')); };
  openSheet("Everyone's drafts", h('div', { class: 'tier-tools' }, pick, help('feed', () => feedSheet(map)), shareBox(() => feedSheet(map))), body);
  next();
}

// A short message at the bottom, with a button if there's something to do about it: ['Undo', undoIt].
function toast(text, act = null) {
  const t = $('toast'), close = () => t.classList.remove('on', 'acts-too');
  t.replaceChildren(h('span', {}, text), act ? button(act[0], () => { close(); act[1](); }) : '');
  t.classList.add('on'); t.classList.toggle('acts-too', !!act);
  clearTimeout(toast.timer); toast.timer = setTimeout(close, act ? 7000 : 2600);
}
// Asks before something that can't be undone. Gives back true or false.
function ask(title, text, yes, cls = 'danger') {
  const d = $('ask');
  $('ask-title').textContent = title; $('ask-text').textContent = text; $('ask-yes').textContent = yes; $('ask-yes').className = cls;
  d.returnValue = ''; d.showModal();
  return new Promise((done) => { d.addEventListener('close', () => done(d.returnValue === 'yes'), { once: true }); });
}
async function copyText() {
  const text = toText(draft, { name: pretty, mode: mapInfo(draft.map).mode, edge: compare(engineState()).edge, url: `${location.origin}/${toHash(draft)}` });
  try { await navigator.clipboard.writeText(text); toast('Draft copied as text'); } catch { openSheet('Copy this text', h('textarea', { class: 'copy', rows: 8, readonly: true, 'aria-label': 'Draft as text', on: { focus: (e) => e.target.select() } }, text)); }
}
async function share() {
  const url = `${location.origin}/${toHash(draft)}`;
  if (touch && navigator.share) { try { await navigator.share({ title: `Draft on ${pretty(draft.map)}`, url }); } catch { /* closed the share sheet */ } return; }
  try { await navigator.clipboard.writeText(url); toast('Link copied'); } catch { openSheet('Copy this link', h('input', { class: 'copy', value: url, readonly: true, 'aria-label': 'Draft link', on: { focus: (e) => e.target.select() } })); }
}

// ---------- dropdowns ----------
// Your rank, with who's best there.
const rankMenu = menu({ id: 'rank', label: 'Your rank', value: rank, cls: 'ranks', pick: (v) => { rank = v; savePerson(); render(); },
  head: h('p', { class: 'menu-head', 'aria-hidden': 'true' }, h('span', {}, 'Your rank'), h('span', {}, 'Top 3')),
  groups: [{ list: RANKS.map(([value, text]) => ({ value, text, art: () => h('i', { class: `gem gem-${value || 'all'}`, 'aria-hidden': 'true' }), side: () => tiers('all', value || null).flatMap((t) => t.list).slice(0, 3).map((x) => face(x.slug, { size: 28 })) })) }] });
$('rank-at').replaceWith(rankMenu);
// Every Ranked map under its mode. "first" goes above them, and "whole" adds a row for each whole mode.
function mapMenu({ id, value, pick, first, whole = false }) {
  const diamond = (mode = '') => () => h('i', { class: `dot ${mode && `mode-${mode}`}`, 'aria-hidden': 'true' });
  const groups = [{ list: [{ ...first, art: diamond() }] }, ...MODES.map((mode) => ({ name: whole ? null : pretty(mode), cls: `mode-${mode}`, list: [
    ...(whole ? [{ value: mode, text: `All ${pretty(mode)}`, art: diamond(mode) }] : []),
    ...pool.filter((m) => stats.maps[m].mode === mode).sort().map((m) => ({ value: m, text: pretty(m), art: () => mapPicture(m, 'small') }))] }))];
  return menu({ id, label: 'Map', value, groups, pick, find: whole ? 'Find a map or mode' : 'Find a map', cls: 'maps-menu', match: (q) => [...(whole ? MODES.filter((m) => squash(pretty(m)).startsWith(squash(q))) : []), ...mapsFor(q)] });
}
// Maps that fit what you typed: by name, by mode, or a small typo.
function mapsFor(q) {
  const k = squash(q), inside = pool.filter((m) => squash(pretty(m)).includes(k) || squash(pretty(stats.maps[m].mode)).startsWith(k)), typo = findMap(q).slug;
  return inside.length ? inside : typo && pool.includes(typo) ? [typo] : [];
}

// ---------- pop-up sheet ----------
function openSheet(title, ...body) { sheetFrom(null, title, ...body); }
function sheetFrom(back, title, ...body) {
  $('sheet-title').textContent = title;
  $('sheet-body').replaceChildren(...[back && button('Back', back, 'quiet back'), ...body.flat()].filter(Boolean));
  if (!$('sheet').open) $('sheet').showModal();
  $('sheet').scrollTop = 0;
}
// A round "?" next to a heading. It opens a short text and, inside another sheet, goes back to where you were.
const help = (topic, back = null) => button('?', () => sheetFrom(back, HELP[topic][0], h('div', { class: 'help-text' }, HELP[topic][1].map((t) => h('p', {}, t)))), 'help', { 'aria-label': `Explain: ${HELP[topic][0]}`, title: HELP[topic][0] });
const titled = (heading, topic, back) => h('div', { class: 'titled' }, heading, help(topic, back));
const partList = (parts) => h('dl', { class: 'explain' }, parts.map((p) => h('div', {}, h('dt', {}, p.name), h('dd', { class: `score ${p.value >= 0.5 ? 'good' : p.value <= -0.5 ? 'poor' : ''}` }, pts(p.value)), h('dd', { class: 'lines' }, p.lines.map((l) => h('p', {}, l))))));
function scoreSheet(p, next = null, back = null) {
  const again = () => scoreSheet(p, next, back);
  sheetFrom(back, `Why ${p.name} scores ${pts(p.total)}`,
    next ? h('p', { class: 'lead-line' }, explainLead(p, next, friendName())) : null,
    partList(explainPick(p, engineState())),
    h('div', { class: 'total' }, h('span', {}, 'Total'), h('span', { class: 'score' }, pts(p.total))),
    button('What do these points mean?', () => sheetFrom(again, HELP.score[0], h('div', { class: 'help-text' }, HELP.score[1].map((t) => h('p', {}, t)))), 'quiet more'));
}
// ---------- favourites ----------
const star = (slug) => (favs.has(slug) ? h('span', { class: 'star', role: 'img', 'aria-label': 'favourite', title: `One of ${whose()} favourites` }, '★') : null);
function setFavs(next) {
  favs = next; savePerson();
  if (!$('find')?.value) render(); // never wipe a half-typed name
}
function favSheet(back = null) {
  const tile = (b) => { const t = button([face(b, { size: 48, lazy: true }), h('span', {}, pretty(b))], () => {
    const next = new Set(favs); if (!next.delete(b)) next.add(b);
    setFavs(next); t.setAttribute('aria-pressed', String(favs.has(b)));
  }, 'tile', { 'aria-pressed': String(favs.has(b)) }); return t; };
  const top = account ? mains(account) : [];
  sheetFrom(back, `${whose('Your')} favourites`,
    h('p', {}, `Tap the brawlers ${using ? `${friendName()} likes` : 'you like'} to play. ${using ? 'Their' : 'Your'} picks then show how ${using ? 'the' : 'your'} best favourite compares, and ban ideas include whoever beats them.`),
    h('div', { class: 'acts' }, top.length ? button(using ? 'Use their top 5 by trophies' : 'Use my top 5 by trophies', () => { setFavs(new Set(top)); favSheet(back); }, 'quiet') : null, favs.size ? button('Clear all', () => { setFavs(new Set()); favSheet(back); }, 'quiet') : null),
    h('div', { class: 'grid fav-grid' }, Object.keys(stats.overall).sort(byName).map(tile)));
}

// ---------- comparing ----------
// Two brawlers' scores, part by part.
function versusTable(a, b, state) {
  const right = Object.fromEntries(explainPick(b, state).map((p) => [p.name, p.value]));
  const row = (name, x, y, cls = '') => h('tr', { class: cls }, h('th', { scope: 'row' }, name), [[x, y], [y, x]].map(([v, w]) => h('td', { class: v - w >= 0.3 ? 'good' : '' }, pts(v))));
  return h('table', { class: 'versus' }, h('thead', {}, h('tr', {}, h('td', {}), [a, b].map((p) => h('th', { scope: 'col' }, face(p.slug, { size: 56 }), h('span', {}, p.name))))),
    h('tbody', {}, explainPick(a, state).map((p) => row(p.name, p.value, right[p.name] ?? 0)), row('Total', a.total, b.total, 'sum')));
}
function compareSheet(a, b, back = null) {
  const s = engineState();
  const rest = [...new Set([b.slug, ...rankAll(s).map((p) => p.slug)])].filter((x) => x !== a.slug).sort(byName);
  const other = menu({ id: 'compare-with', label: `Compare ${a.name} with`, value: b.slug, pick: (v) => compareSheet(a, scorePick(v, s), back), find: 'Find a brawler', match: (q) => search(q, rest), cls: 'brawlers-menu',
    groups: [{ list: rest.map((x) => ({ value: x, text: pretty(x), art: () => face(x, { size: 32, lazy: true }) })) }] });
  const pick = (p) => button(`Pick ${p.name}`, () => { $('sheet').close(); take(p.slug); }, p.total >= (p === a ? b : a).total ? 'solid' : 'quiet');
  sheetFrom(back, `${a.name} or ${b.name}?`,
    h('p', { class: 'lead-line' }, explainGap(a, b, friendName())),
    versusTable(a, b, s),
    h('div', { class: 'acts' }, pick(a), pick(b)),
    h('p', { class: 'swap-with' }, h('span', { 'aria-hidden': 'true' }, `Compare ${a.name} with`), other));
}
function mapSheet(map, back = null) {
  const again = () => mapSheet(map, back);
  const info = mapInfo(map), top = Object.entries(info.top).filter(([, s]) => s.games >= ENOUGH).sort((a, b) => b[1].wr - a[1].wr);
  const start = isMine() && stats.maps[map] ? rankAll({ ...engineState(), map, side: 'first', seat: null, bans: [], allies: [], enemies: [] }).slice(0, 5) : [];
  const note = h('textarea', { id: 'map-note', rows: 2, maxlength: NOTE, placeholder: 'A comp that works, who to ban, where to stand', on: { change: () => {
    notes = cleanNotes({ ...notes, [map]: note.value }, known.maps); store.set('notes', notes);
    if (!$('find')?.value) render(); // never wipe a half-typed name
  } } }, notes[map] ?? '');
  sheetFrom(back, pretty(map), h('div', { class: 'mapsheet' }, mapPicture(map),
    h('div', {}, h('p', {}, pretty(info.mode)),
      h('label', { for: 'map-note', class: 'note-label' }, 'Your note for this map'), note,
      start.length ? [h('h3', {}, `${whose('Your')} best brawlers here`), h('ul', { class: 'who-list' }, start.map((p) => h('li', {}, button([face(p.slug), h('span', {}, p.name), h('span', { class: `tile-score ${p.total >= 1 ? 'good' : p.total <= -1 ? 'poor' : ''}` }, pts(p.total))], () => brawlerSheet(p.slug, again), 'tile'))))] : null,
      h('h3', {}, `Highest win rates here (${ENOUGH}+ games)`),
      !top.length ? h('p', { class: 'gist' }, stats.maps[map] ? 'Not enough games here yet. Until then, scores use win rates in this mode.' : "This map isn't in Ranked right now.") : null,
      h('ol', { class: 'tops' }, top.map(([b, s]) => h('li', {}, face(b, { size: 36 }), h('span', { class: 'who' }, pretty(b)), h('span', { class: 'score' }, `${s.wr.toFixed(1)}%`), h('span', { class: 'gist' }, `${s.games.toLocaleString('en-US')} games`)))),
      info.trios.length ? [h('h3', {}, 'Best trios here'),
      h('ul', { class: 'trios' }, bestTrios(map).map((t) => h('li', {}, t.team.map((b) => face(b, { size: 36, label: true })), h('span', { class: 'score' }, `${t.wr.toFixed(0)}%`), h('span', { class: 'gist' }, `${t.games.toLocaleString('en-US')} games`)))),
      h('p', { class: 'gist' }, 'Few games each, so take these lightly.')] : null,
      stats.maps[map] ? button('Full tier list', () => tierSheet(map, again), 'quiet more') : null)));
}
let tierRole = null, tierMine = false, tierFull = true;
const LISTS = stats.lists?.from ?? [];
const shortDay = (d) => new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'long' });
const tierTile = (x, back) => h('li', { 'data-b': x.slug }, button([face(x.slug, { size: 44, lazy: true }), h('span', {}, pretty(x.slug))], () => brawlerSheet(x.slug, back), 'tile'));
const tierOf = (slug) => tiers('all', rank || null).find((t) => t.list.some((x) => x.slug === slug)).name;
const mini = (b) => [face(b, { size: 28, lazy: true }), pretty(b)];
// Best counter, best target, best team-mate, best map and best mode
function bestList(slug) {
  const b = bestOf(slug), row = (name, value) => (value ? h('div', {}, h('dt', {}, name), h('dd', {}, value)) : null);
  return h('dl', { class: 'bests' }, row('Best counter', b.counter && mini(b.counter.slug)), row('Best against', b.prey && mini(b.prey.slug)), row('Best with', b.mate && mini(b.mate.slug)), row('Best map', pretty(b.map)), row('Best mode', pretty(b.mode)));
}
// Under the maps, so the best brawlers right now are one glance away.
function tierPreview() {
  return h('section', { class: 'home-tiers' },
    h('div', { class: 'home-tiers-head' }, h('h2', {}, 'Tier list'), button('Full tier list', () => tierSheet('all'), 'quiet')),
    h('p', { class: 'gist' }, LISTS.length ? `Average of ${LISTS.length} Ranked tier lists${rank ? ', for your rank' : ''}` : 'Strongest in Ranked'),
    tiers('all', rank || null).slice(0, 2).filter((t) => t.list.length).map((t) => h('div', { class: `tier tier-${t.name}` }, h('h3', {}, t.name), h('ul', {}, t.list.map((x) => tierTile(x, null))))));
}
function tierSheet(map = stats.maps[draft.map] ? draft.map : 'all', back = null) {
  const again = () => tierSheet(map, back);
  const pick = mapMenu({ id: 'tier-map', value: map, pick: (v) => tierSheet(v, back), first: { value: 'all', text: 'All maps' }, whole: true });
  const show = (b) => (!tierRole || traits[b].role === tierRole) && (!tierMine || owned.has(b));
  const row = (t) => {
    const list = t.list.filter((x) => show(x.slug));
    return h('div', { class: `tier tier-${t.name}` }, h('h3', {}, t.name),
      list.length && tierFull ? h('ul', { class: 'full' }, list.map((x) => h('li', { 'data-b': x.slug }, button([face(x.slug, { size: 48, lazy: true }), h('span', {}, pretty(x.slug))], () => brawlerSheet(x.slug, again), 'tile'), bestList(x.slug))))
      : list.length ? h('ul', {}, list.map((x) => tierTile(x, again))) : h('p', { class: 'gist' }, 'Nobody'));
  };
  const all = tiers(map, rank || null), weak = all.at(-1);
  const none = h('p', { class: 'note', role: 'status' });
  const find = h('input', { type: 'search', id: 'tier-find', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', placeholder: 'Find a brawler', 'aria-label': 'Find a brawler', on: {
    input: () => {
      const q = find.value.trim(), body = $('sheet-body'), rows = [...body.querySelectorAll('[data-b]')], hits = q ? new Set(search(q, rows.map((li) => li.dataset.b))) : null;
      for (const li of rows) li.hidden = !!hits && !hits.has(li.dataset.b);
      for (const t of body.querySelectorAll('.tier')) t.hidden = !!hits && !t.querySelector('[data-b]:not([hidden])');
      const low = body.querySelector('.weak'); low.hidden = !!hits && !low.querySelector('[data-b]:not([hidden])'); if (hits && !low.hidden) low.open = true;
      none.textContent = hits && !hits.size ? `Nobody here matches "${q}"` : '';
    },
    keydown: (e) => { if (e.key !== 'Enter' || e.isComposing) return; e.preventDefault(); const first = find.value.trim() && $('sheet-body').querySelector('.tier:not([hidden]) [data-b]:not([hidden])'); if (first) brawlerSheet(first.dataset.b, again); },
  } });
  sheetFrom(back, 'Tier list',
    h('div', { class: 'tier-tools' }, pick, find,
      help('tiers', again),
      button('Best picks', () => { tierFull = !tierFull; again(); }, 'role', { 'aria-pressed': String(tierFull) }),
      owned.size ? button(using ? `Only ${friendName()}'s` : 'Only mine', () => { tierMine = !tierMine; again(); }, 'role', { 'aria-pressed': String(tierMine) }) : null),
    h('div', { class: 'roles', role: 'group', 'aria-label': 'Show one class' }, ROLES.map(([k, label]) => button(label, () => { tierRole = tierRole === k ? null : k; again(); }, 'role', { 'aria-pressed': String(tierRole === k) }))),
    none,
    all.slice(0, -1).map(row),
    h('details', { class: 'weak' }, h('summary', {}, `D tier, ${weak.list.filter((x) => show(x.slug)).length} brawlers`), row(weak)),
    h('p', { class: 'gist' }, map !== 'all' ? ['Ranked by how each brawler does there, from ', h('a', { href: 'https://brawlzone.net/ranked', target: '_blank', rel: 'noopener' }, 'BrawlZone'), ...(stats.here ? [' and ', h('a', { href: stats.here.from.url, target: '_blank', rel: 'noopener' }, stats.here.from.name)] : []), '. Brawlers few people play count for less.']
      : LISTS.length ? ['The average of ', ...LISTS.flatMap((l, i) => [i ? (i === LISTS.length - 1 ? ' and ' : ', ') : '', h('a', { href: l.url, target: '_blank', rel: 'noopener' }, l.name), l.weight > 1 ? ' (counts twice)' : null]), `, from Ranked games between ${shortDay(`${stats.lists.since}T12:00`)} and ${shortDay(stats.lists.at)}. Brawlers few people play count for less.`] : "Based on this site's own scores.", " It doesn't know who's banned or picked, so in a draft go by the suggestions."));
}
function brawlerSheet(slug, back = null) {
  const again = () => brawlerSheet(slug, back);
  const all = stats.overall[slug], b = stats.brawlers[slug], mine = account?.brawlers[slug];
  const free = draft.phase === 'picks' && !turn(draft).done && turn(draft).mine && !taken().has(slug) && !botTurn() && (!draft.practice || draft.hint);
  const now = free && all ? scorePick(slug, engineState()) : null, top = now ? rankAll(engineState()).find((p) => p.slug !== slug) : null;
  // The same numbers the draft uses, so the top one is always the best counter
  const duels = (side) => Object.fromEntries(Object.keys(stats.overall).map((o) => [o, o === slug ? null : realMatchup(slug, o)]).filter(([, x]) => x && side * x.d > 0));
  const group = (title, list) => { const l = Object.entries(list ?? {}).sort((x, y) => Math.abs(y[1].d) - Math.abs(x[1].d)).slice(0, 6);
    return l.length ? h('section', {}, h('h3', {}, title), h('ul', { class: 'who-list' }, l.map(([o, x]) => h('li', {}, button([face(o, { size: 44 }), h('span', {}, pretty(o)), h('span', { class: `tile-score ${x.d > 0 ? 'good' : 'poor'}` }, pts(x.d))], () => brawlerSheet(o, again), 'tile'))))) : null; };
  sheetFrom(back, pretty(slug),
    h('div', { class: 'about' }, face(slug, { size: 96 }), h('div', {},
      h('p', {}, h('strong', {}, ROLE_NAME[traits[slug].role] ?? 'New')),
      traits[slug].conf === 0 ? h('p', { class: 'gist' }, "New here, so where there's no data yet its strengths are guessed from its class.") : null,
      h('p', {}, all ? `${tierOf(slug)} tier overall. Wins ${all.wr.toFixed(1)}% of Ranked games. In ${all.pick.toFixed(1)}% of picks and banned in ${all.ban.toFixed(0)}% of drafts.` : 'Too new for Ranked stats.'),
      mine ? h('p', { class: 'gist' }, `Yours is Power ${mine.power} with a best of ${mine.best.toLocaleString('en-US')} trophies.`) : null,
      all ? button(favs.has(slug) ? '★ Favourite' : 'Add to favourites', () => { const next = new Set(favs); if (!next.delete(slug)) next.add(slug); setFavs(next); again(); }, `quiet ${favs.has(slug) ? 'is-fav' : ''}`, { 'aria-pressed': String(favs.has(slug)) }) : null)),
    all ? bestList(slug) : null,
    now ? h('section', { class: 'in-draft' }, h('h3', {}, 'In this draft'), h('p', { class: 'score' }, pts(now.total)), reasonList(now.reasons), h('div', { class: 'acts' }, button(`Pick ${pretty(slug)}`, () => { $('sheet').close(); take(slug); }, 'solid'), button('Explain the score', () => scoreSheet(now, null, again), 'quiet'), top ? button(`Compare with ${top.name}`, () => compareSheet(now, top, again), 'quiet') : null)) : null,
    all ? h('section', {}, h('h3', {}, 'Best maps'), h('ul', { class: 'best-maps' }, bestMaps(slug, rank || null).map((m) => h('li', {}, button([mapPicture(m.map), h('span', {}, pretty(m.map))], () => mapSheet(m.map, again), 'map'))))) : null,
    group('Beats', duels(1)), group('Loses to', duels(-1)),
    stats.counters?.since && all ? h('p', { class: 'gist dates' }, `Those are from Ranked games since ${shortDay(`${stats.counters.since}T12:00`)}. Team-mates can include trophy games.`) : null,
    group('Good with', Object.fromEntries(Object.entries(b?.mates ?? {}).filter(([o, x]) => x.d > 0 && stats.overall[o]))));
}
let historyShow = 'all', lastGone = null;
const openable = (x) => x.side && fromHash(toHash({ ...x, bans: x.bans ?? [] }), known);
function reopen(x) {
  $('sheet').close();
  if (draft.phase !== 'map') past.push(draft);
  future = [];
  const at = x.me ? x.allies.indexOf(x.me) : -1;
  put({ ...fresh(), id: x.id, phase: 'picks', map: x.map, side: x.side, bans: [...(x.bans ?? [])], allies: [...x.allies], enemies: [...x.enemies], seat: at < 0 ? null : seats(x.side)[at] });
}
function forget(x) {
  takeDown([x]);
  lastGone = x;
  gone = [...gone, { id: x.id, map: x.map, at: x.at, allies: x.allies, enemies: x.enemies }].slice(-50); store.set('history-gone', gone);
  saveHistory(history.filter((y) => y.id !== x.id)); historySheet(); render();
}
function bringBack() {
  const x = lastGone; lastGone = null;
  gone = gone.filter((g) => g.id !== x.id); store.set('history-gone', gone);
  saveHistory([...history, x].sort((a, b) => b.at - a.at).slice(0, KEEP)); historySheet(); render();
}
function historySheet() {
  const shown = history.filter((x) => historyShow === 'all' || x.result === historyShow);
  const r = record(history);
  const line = (label, c) => (c.played ? h('div', {}, h('dt', {}, label), h('dd', {}, `${c.won} won, ${c.lost} lost`)) : null);
  const setting = (id, res) => { saveHistory(setResult(history, id, res)); historySheet(); render(); };
  openSheet('Your drafts',
    !history.length ? h('p', {}, 'Finished drafts show up here. Mark each one won or lost, or connect your account and it happens by itself. Then you can see how often a better draft really wins for you.') : null,
    r.all.played ? h('dl', { class: 'record' }, line('Overall', r.all), line('When your draft looked better', r.ahead), line('When theirs looked better', r.behind)) : null,
    lastGone ? h('p', { class: 'skipped' }, h('span', {}, `Deleted your ${pretty(lastGone.map)} draft.`), button('Undo', bringBack, 'quiet')) : null,
    r.all.played ? h('div', { class: 'roles', role: 'group', 'aria-label': 'Show drafts' }, [['all', 'All'], ['won', 'Won'], ['lost', 'Lost']].map(([k, label]) => button(label, () => { historyShow = k; historySheet(); }, 'role', { 'aria-pressed': String(historyShow === k) }))) : null,
    h('ul', { class: 'past' }, shown.map((x) => h('li', {},
      h('div', { class: 'past-head' }, h('strong', {}, pretty(x.map)), h('span', { class: 'gist' }, `${new Date(x.at).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}${x.auto ? ', result from your battle log' : ''}`), h('span', { class: 'score' }, pts(x.edge))),
      teamsRow(x),
      h('div', { class: 'past-acts' }, resultButtons(x, setting), openable(x) ? button('Open', () => reopen(x), 'quiet') : null, button('Delete', () => forget(x), 'quiet', { 'aria-label': `Delete your draft on ${pretty(x.map)}` }))))),
    h('div', { class: 'acts' }, r.all.played ? button('Your stats', statsSheet, 'quiet') : null,
    history.length ? button('Delete all drafts', async () => { if (await ask('Delete all drafts?', `This deletes ${history.length === 1 ? 'your saved draft and its result' : `all ${history.length} saved drafts and their results`}. It can't be undone.`, 'Delete')) { store.set('history-since', Date.now()); lastGone = null; takeDown(history); saveHistory([]); historySheet(); render(); } }, 'quiet') : null));
}
function statsSheet() {
  const b = breakdown(history);
  const list = (title, rows, pic, none) => h('section', {}, h('h3', {}, title), rows.length ? h('ul', { class: 'tally' }, rows.slice(0, 8).map((x) => h('li', {}, pic(x.slug), h('strong', {}, pretty(x.slug)), h('span', { class: 'score' }, `won ${x.won} of ${x.played}`)))) : h('p', { class: 'gist' }, none));
  sheetFrom(historySheet, 'Your stats',
    h('p', { class: 'gist' }, 'A handful of games is mostly luck, so trust the ones with 10 or more.'),
    list('Maps', b.maps, (m) => mapPicture(m, 'small'), ''),
    list('Playing as', b.you, (x) => face(x, { size: 40 }), 'Set which pick is yours in a draft, or connect your account, and this fills in.'),
    list('Tough opponents', b.tough, (x) => face(x, { size: 40 }), "Nobody yet. This needs at least two games against a brawler."));
}
const teamsRow = (x) => h('span', { class: 'past-teams' }, h('span', { class: 'pair-of ours' }, x.allies.map((b) => face(b, { size: 36, label: true, lazy: true }))), h('span', {}, 'vs'), h('span', { class: 'pair-of theirs' }, x.enemies.map((b) => face(b, { size: 36, label: true, lazy: true }))));
const resultButtons = (x, act) => h('div', { class: 'result', role: 'group', 'aria-label': `Result on ${pretty(x.map)}` },
  button('Won', () => act(x.id, 'won'), `quiet ${x.result === 'won' ? 'won' : ''}`, { 'aria-pressed': String(x.result === 'won') }),
  button('Lost', () => act(x.id, 'lost'), `quiet ${x.result === 'lost' ? 'lost' : ''}`, { 'aria-pressed': String(x.result === 'lost') }));

// ---------- pieces ----------
function mapScreen() {
  const choose = (m) => (practising ? startPractice(m) : change((d) => { d.map = m; d.phase = 'bans'; }));
  const recent = [...new Set(history.map((x) => x.map))].filter((m) => stats.maps[m]).slice(0, 4);
  const today = form(history);
  const played = Object.fromEntries(breakdown(history).maps.map((x) => [x.slug, x]));
  const none = h('p', { class: 'note', role: 'status' });
  const modes = h('div', { class: 'modes' }, MODES.map((mode) => h('div', { class: `mode mode-${mode}` },
    h('h3', {}, pretty(mode)),
    pool.filter((m) => stats.maps[m].mode === mode).sort().map((m) =>
      button([mapPicture(m), h('span', {}, pretty(m)), played[m] ? h('small', {}, `Won ${played[m].won} of ${played[m].played}`) : null], () => choose(m), 'map', { 'data-map': m })))));
  // Typing hides the other maps, and Enter takes the first one left.
  const wanted = (q) => (squash(q) ? mapsFor(q) : pool);
  const narrow = () => {
    const keep = new Set(wanted(find.value));
    for (const b of modes.querySelectorAll('.map')) b.hidden = !keep.has(b.dataset.map);
    for (const m of modes.children) m.hidden = !m.querySelector('.map:not([hidden])');
    none.textContent = keep.size ? '' : `No Ranked map matches "${find.value.trim()}"`;
  };
  const find = h('input', { type: 'search', id: 'find-map', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', enterkeyhint: 'go', placeholder: 'Find a map or mode', 'aria-label': 'Find a map or mode',
    on: { input: narrow, keydown: (e) => { if (e.key !== 'Enter' || e.isComposing || !find.value.trim()) return; e.preventDefault(); const first = modes.querySelector('.mode:not([hidden]) .map:not([hidden])'); if (first) choose(first.dataset.map); } } });
  return h('section', { class: 'maps' },
    h('div', { class: 'maps-head' }, h('h2', {}, practising ? 'Practice on which map?' : 'Which map is it?'),
      h('div', { class: 'maps-tools' }, practising
        ? [button('Random map', () => startPractice(), 'solid'), button('Cancel', () => { practising = false; render(); }, 'quiet')]
        : [find, past.length ? button('Back to last draft', undo, 'quiet') : null, button('Practice draft', () => { practising = true; render(); }, 'quiet'), button('Tier list', () => tierSheet('all'), 'quiet narrow-only')])),
    h('p', { class: 'fresh' }, today.won + today.lost ? h('strong', {}, `Today: ${today.won} won, ${today.lost} lost${today.run >= 3 ? `, ${today.run} ${today.last === 'won' ? 'wins' : 'losses'} in a row` : ''}. `) : null, freshness(stats)),
    practising ? h('div', { class: 'lead' }, h('p', {}, forFriend() ? `Draft against bots from a random side and pick, with ${friendName()}'s brawlers.` : 'Draft against bots from a random side and pick.'),
      friends.length ? null : button("Practice with a friend's account", () => friendSheet(), 'quiet')) : null,
    recent.length ? h('div', { class: 'recent' }, h('h3', {}, 'Played lately'), recent.map((m) => button([mapPicture(m, 'small'), h('span', {}, pretty(m))], () => choose(m), 'quiet'))) : null,
    none, modes,
    practising ? null : feedPreview(),
    practising ? null : tierPreview());
}

function board() {
  const t = turn(draft), banning = draft.phase === 'bans';
  const mood = banning || t.done ? 'neutral' : t.mine ? 'mine' : 'theirs';
  const n = draft.allies.length + draft.enemies.length;
  const solo = draft.seat !== null;
  const title = banning ? (!draft.practice ? 'Enter the bans' : maxBans() === 1 ? 'Your ban' : 'Your three bans') : fixing ? `Swap out ${pretty(draft[fixing.team][fixing.i])}` : t.done ? 'Draft finished'
    : botTurn() ? (t.mine ? 'Team-mate is picking' : "They're picking")
    : !t.mine ? (t.streak === 2 ? 'They pick two' : 'They pick')
    : !solo ? (t.streak === 2 ? 'Your team picks two' : 'Your team picks')
    : mineNow() ? 'Your pick' : draft.seat === n + 1 && t.streak === 2 ? 'Team-mate picks, then you' : 'Team-mate picks';
  const slot = (who, i) => {
    const mine = (who === 'F') === (draft.side === 'first');
    const team = mine ? 'allies' : 'enemies', at = ORDER.slice(0, i).filter((x) => x === who).length;
    const slug = draft[team][at], now = !banning && i === n, seat = mine && draft.seat === i;
    const swap = fixing?.team === team && fixing.i === at;
    const filled = slug ? [face(slug, { size: 96 }), h('b', { class: 'order', 'aria-hidden': 'true' }, seat ? 'You' : String(i + 1)), h('span', { class: 'name' }, pretty(slug))] : null;
    const inside = slug && !draft.practice ? button(filled, () => { fixing = swap ? null : { team, i: at }; render(); }, '', { 'aria-label': `Pick ${i + 1}, ${seat ? 'you' : mine ? 'your team' : 'their team'}: ${pretty(slug)}. Swap it`, 'aria-pressed': String(swap), title: 'Entered wrong? Swap it' })
      : slug ? h('span', { class: 'still' }, h('span', { class: 'sr' }, `Pick ${i + 1}, ${seat ? 'you' : mine ? 'your team' : 'their team'}: `), filled)
      : mine && !banning && !draft.practice ? button(seat ? 'You' : String(i + 1), () => { draft.seat = seat ? null : i; showMore = false; store.set('draft', draft); render(); }, '', { 'aria-label': seat ? `Pick ${i + 1} is yours. Unset it` : `Make pick ${i + 1} yours`, title: seat ? 'This is your pick' : 'Tap if this pick is yours' })
      : [h('span', { class: 'sr' }, `Pick ${i + 1}, ${seat ? 'you' : mine ? 'your team' : 'their team'}`), h('span', { 'aria-hidden': 'true' }, seat ? 'You' : String(i + 1))];
    return h('li', { class: `slot ${mine ? 'us' : 'them'}${slug ? ' full' : ''}${now ? ' now' : ''}${seat ? ' seat' : ''}${swap ? ' swap' : ''}`, 'aria-current': now ? 'step' : null }, inside);
  };
  const team = (mine) => h('div', { class: `team ${mine ? 'us' : 'them'}` }, h('h3', {}, mine ? 'Your team' : 'Their team'),
    h('ol', { class: 'slots' }, ORDER.map((who, i) => (((who === 'F') === (draft.side === 'first')) === mine ? slot(who, i) : null))));
  const swapTeams = () => {
    change((d) => Object.assign(d, swapSides(d)));
    if (turn(draft).done && counts()) saveDraft();
    toast('Teams swapped');
  };
  return h('section', { class: `board ${mood}`, 'aria-label': 'Draft board' },
    h('div', { class: `board-in ${banning ? 'setup' : 'stage'}` },
      h('div', { class: 'mid' },
      button(mapPicture(draft.map), () => mapSheet(draft.map), 'minimap', { 'aria-label': `See ${pretty(draft.map)} and who wins there` }),
      h('div', { class: 'say' },
        h('h2', { 'aria-live': 'polite' }, title),
        h('p', {}, `${draft.practice ? 'Practice on ' : ''}${pretty(draft.map)}, ${pretty(mapInfo(draft.map).mode)}${stats.maps[draft.map] ? '' : ' (not in Ranked right now)'}`),
        notes[draft.map] ? h('p', { class: 'my-note' }, h('strong', {}, 'Your note: '), notes[draft.map]) : null,
        !banning && n >= TELLING && !t.done && (!draft.practice || draft.hint) ? meter() : null),
      h('div', { class: 'tools' },
        past.length ? button('Undo', undo, `ghost ${t.done && !banning ? '' : 'docked'}`) : null,
        future.length ? button('Redo', redo, 'ghost') : null,
        !banning && !draft.practice ? button('Swap teams', swapTeams, 'ghost', { title: 'Teams the wrong way round? This swaps them' }) : null,
        n && !draft.practice ? button('Share', share, 'ghost') : null,
        button('New draft', () => newDraft(), 'ghost'))),
      banning ? banTray() : [team(true), team(false)],
      !banning && draft.bans.length ? h('p', { class: 'banned' }, 'Banned ', draft.bans.map((b) => face(b, { size: 32, label: true }))) : null));
}

function meter() {
  const e = project(engineState());
  return h('p', { class: 'meter' }, h('strong', {}, `${Math.abs(e) < CLEAR ? 'About even so far' : e > 0 ? "You're ahead so far" : "They're ahead so far"} (${pts(e)})`), help('meter'));
}
function banTray() {
  const choice = (name, value, on, text, act) => h('label', { class: 'side' },
    h('input', { type: 'radio', name, value: String(value), checked: on, on: { change: () => { act(); store.set('draft', draft); render(); document.querySelector(`input[name=${name}]:checked`)?.focus(); } } }), h('span', {}, text));
  const side = (v, text) => choice('side', v, draft.side === v, text, () => {
    const place = seats(draft.side).indexOf(draft.seat);
    draft.side = v; draft.seat = place < 0 ? null : seats(v)[place];
  });
  return h('div', { class: 'ban-tray' },
    h('ul', { class: `bans ${draft.practice ? 'few' : ''}` }, Array.from({ length: maxBans() }, (_, i) => {
      const b = draft.bans[i];
      return h('li', { class: b ? 'full' : '' }, b ? button([face(b), h('span', {}, pretty(b))], () => change((d) => d.bans.splice(i, 1)), '', { 'aria-label': `Remove ban on ${pretty(b)}` }) : null);
    })),
    h('fieldset', {}, h('legend', { class: 'sr' }, 'Who picks first?'), side('first', 'We pick first'), side('second', 'They pick first')),
    h('fieldset', { class: 'seats' }, h('legend', {}, 'Which pick is yours?', help('seat')), seats(draft.side).map((i) => choice('seat', i, draft.seat === i, String(i + 1), () => { draft.seat = i; if (draft.practice) draft.bans = draft.bans.slice(0, maxBans()); })), choice('seat', 'all', draft.seat === null, 'All', () => { draft.seat = null; })),
    button(draft.bans.length || draft.practice ? 'Start picks' : 'Start without bans', () => change((d) => { if (d.practice) d.bans.push(...botBans({ ...d, rank: rank || null }, MAX_BANS - Math.max(maxBans(d), d.bans.length))); else if (d.bans.length) { lastBans = [...d.bans]; store.set('last-bans', lastBans); } d.phase = 'picks'; }), 'go'));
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

function pairText([a, b]) {
  const n = draft.allies.length + draft.enemies.length;
  if (draft.seat === n) return `You take ${pretty(a)}, team-mate takes ${pretty(b)}`;
  if (draft.seat === n + 1) return `Team-mate takes ${pretty(a)}, you take ${pretty(b)}`;
  return `${pretty(a)} and ${pretty(b)}`;
}
function suggestions(ranking) {
  const { picks, pair, ranked, mine } = ranking;
  ideas = picks.map((p) => p.slug);
  if (!picks.length && draft.skip?.length) return h('section', { class: 'suggest' }, h('h2', {}, 'You skipped everyone who was left'), h('div', { class: 'acts' }, button('Show skipped again', unskip, 'solid')));
  if (!picks.length) return h('section', { class: 'suggest' }, h('h2', {}, `None of ${whose()} brawlers are left`), h('p', {}, `See the best picks in general, or tick more brawlers under ${using ? 'their' : 'your'} account.`), h('div', { class: 'acts' }, button('See in general', () => setView('all'), 'solid')));
  const [best, ...rest] = picks;
  const fav = mine && (isMine() || !hasMine()) ? ranked.find((p) => favs.has(p.slug)) : null, apart = fav && !picks.includes(fav) ? fav : null;
  const option = (p) => h('li', {},
    h('details', {},
      h('summary', {}, face(p.slug, { size: 52 }), h('span', { class: 'who' }, p.name, star(p.slug)), h('span', { class: 'gist' }, p.reasons[0]), h('span', { class: 'score' }, pts(p.total)), whyTag()),
      reasonList(p.reasons), matchupFaces(p.slug), h('div', { class: 'acts' }, button('Explain the score', () => scoreSheet(p), 'quiet'), button(`Compare with ${best.name}`, () => compareSheet(best, p), 'quiet'), button('Not this one', () => skip(p.slug), 'quiet'))),
    button(['Pick', keycap(p.slug)], () => take(p.slug), 'quiet', { 'aria-label': `Pick ${p.name}` }));
  const parts = [['Map', best.parts.strength], ['Counters', best.parts.counter], ['Team-mates', best.parts.synergy + best.parts.team], ['Risk', best.parts.risk]];
  if (me && mine && isMine()) parts.push([friendName() ?? 'You', best.parts.you]);
  const label = !mine ? 'Best pick for your team-mate' : !hasMine() ? 'Best pick' : isMine() ? `Best pick for ${friendName() ?? 'you'}` : 'Best pick in general';
  return h('section', { class: 'suggest' },
    h('article', { class: 'best' },
      h('div', { class: 'best-head' }, button(face(best.slug, { size: 120 }), () => brawlerSheet(best.slug), 'portrait', { 'aria-label': `More about ${best.name}` }), h('div', {}, h('h2', {}, best.name, star(best.slug)), h('p', { class: 'whose' }, label)), h('span', { class: 'score' }, h('span', { class: 'sr' }, 'Score '), pts(best.total))),
      reasonList(best.reasons),
      h('div', { class: 'acts' }, button([`Pick ${best.name}`, keycap(best.slug)], () => take(best.slug), 'solid'), button('Explain the score', () => scoreSheet(best, ranked[1]), 'quiet'), button('Not this one', () => skip(best.slug), 'quiet', { title: 'Leave it out of the suggestions for this draft' })),
      matchupFaces(best.slug),
      h('dl', { class: 'parts' }, parts.map(([k, v]) => h('div', {}, h('dt', {}, k), h('dd', {}, bar(v), h('span', {}, pts(v))))))),
    draft.skip?.length ? h('p', { class: 'skipped' }, h('span', {}, `Skipping ${draft.skip.map(pretty).join(', ')} in this draft.`), button('Show again', unskip, 'quiet')) : null,
    mine ? otherView(best) : null,
    pair ? h('p', { class: 'pair' }, h('span', {}, 'Best two together', help('pair')), pair.picks.map((b) => face(b, { size: 36 })), h('strong', {}, pairText(pair.picks))) : null,
    apart ? [h('h3', {}, `${whose('Your')} best favourite, ${place(ranked.indexOf(apart) + 1)} overall`), h('ul', { class: 'others' }, option(apart))] : null,
    rest.length ? h('h3', {}, 'Also good') : null,
    h('ul', { class: 'others' }, rest.map(option)),
    ranked.length > 5 ? button(showMore ? 'Show fewer' : 'Show 10 more', () => { showMore = !showMore; render(); }, 'quiet more') : null);
}

const skip = (slug) => change((d) => { d.skip = [...(d.skip ?? []), slug]; });
const unskip = () => change((d) => { d.skip = []; });
// What the other side of the switch would say, when it's someone else.
function otherView(best) {
  if (!hasMine()) return null;
  const top = rankAll({ ...engineState(!isMine()), skip: draft.skip })[0];
  if (!top || top.slug === best.slug) return null;
  const missing = isMine() && owned.size && !owned.has(top.slug);
  return h('p', { class: 'other-view' }, face(top.slug, { size: 36 }),
    h('span', {}, isMine() ? 'In general it would be ' : using ? `For ${friendName()} it would be ` : 'For your account it would be ', h('strong', {}, top.name), ` (${pts(top.total)})`, missing ? `, who isn't in ${whose()} brawlers` : ''),
    button(isMine() ? 'See in general' : using ? `See ${friendName()}'s` : 'See mine', () => setView(isMine() ? 'all' : 'me'), 'quiet'));
}
const keycap = (slug) => { const i = ideas.indexOf(slug); return !touch && i >= 0 && i < KEYS ? h('kbd', { 'aria-hidden': 'true' }, String(i + 1)) : null; };
const whyTag = () => h('span', { class: 'why-tag' }, 'Why?');
function guess() {
  return h('section', { class: 'suggest' }, h('h2', { class: 'plain' }, 'Who would you pick?'),
    h('p', {}, 'Choose from the list. You\'ll see how it compares at the end.'),
    button('Show suggestions', () => { draft.hint = true; store.set('draft', draft); render(); }, 'quiet more'));
}
function banIdeas() {
  const list = suggestBans(engineState());
  const shield = protect(), kind = `${whose()} ${favs.size ? 'favourites' : 'best brawlers'}`;
  const bad = new Map((shield.size ? guard(engineState(), shield, 8) : []).map((x) => [x.slug, x]));
  const risky = [...bad.values()].filter((x) => !list.some((b) => b.slug === x.slug)).slice(0, 2);
  const full = draft.bans.length >= maxBans();
  ideas = list.map((b) => b.slug);
  const beaten = using || (hasMine() && !isMine()) ? [] : breakdown(history).tough.filter((x) => stats.overall[x.slug] && !draft.bans.includes(x.slug)).slice(0, 2);
  return h('section', { class: 'suggest' },
    !draft.bans.length && lastBans.length && !draft.practice ? h('p', { class: 'last-bans' }, button(['Same bans as last time', h('span', { class: 'faces' }, lastBans.map((b) => face(b, { size: 28, label: true })))], () => takeMany(lastBans), 'quiet')) : null,
    titled(h('h2', { class: 'plain' }, 'Worth banning here'), 'bans'),
    h('ul', { class: 'others' }, list.map((b) => h('li', {},
      h('details', {}, h('summary', { class: 'no-score' }, face(b.slug, { size: 52 }), h('span', { class: 'who' }, b.name),
        h('span', { class: 'gist' }, `${b.str.top ? `Wins ${b.str.top.wr.toFixed(1)}% on this map` : 'Strong in this mode'}, banned in ${b.str.ban.toFixed(0)}% of drafts`), whyTag()),
        partList(explainBan(b, engineState())), bad.has(b.slug) ? h('p', { class: 'also' }, `★ Also beats ${bad.get(b.slug).beats.map((x) => pretty(x.slug)).join(', ')} from ${kind}.`) : null),
      button(['Ban', keycap(b.slug)], () => take(b.slug), 'quiet', { 'aria-label': `Ban ${b.name}`, disabled: full })))),
    risky.length ? [h('h3', {}, `To protect ${kind}`), h('ul', { class: 'others' }, risky.map((x) => h('li', {},
      h('details', {}, h('summary', { class: 'no-score' }, face(x.slug, { size: 52 }), h('span', { class: 'who' }, pretty(x.slug)),
        h('span', { class: 'gist' }, `Beats ${x.beats.slice(0, 3).map((b) => pretty(b.slug)).join(', ')}`), whyTag()),
        h('ul', { class: 'why' }, x.beats.map((b) => h('li', {}, `${pretty(b.slug)} loses to it by ${Math.abs(b.d).toFixed(1)} points here.`)))),
      button('Ban', () => take(x.slug), 'quiet', { 'aria-label': `Ban ${pretty(x.slug)}`, disabled: full }))))] : null,
    beaten.length ? [h('h3', {}, 'You often lose to'), h('ul', { class: 'others' }, beaten.map((x) => h('li', {},
      h('div', { class: 'line' }, face(x.slug, { size: 52 }), h('span', { class: 'who' }, pretty(x.slug)), h('span', { class: 'gist' }, `You've lost ${x.played - x.won} of ${x.played} games against it`)),
      button('Ban', () => take(x.slug), 'quiet', { 'aria-label': `Ban ${pretty(x.slug)}`, disabled: full }))))] : null,
    button(favs.size ? `${whose('Your')} favourites (${favs.size})` : 'Choose favourites', () => favSheet(), 'quiet more'));
}

// The same engine run from their side of the draft.
function theirIdeas() {
  const list = rankAll({ ...flip(draft), rank: rank || null }).slice(0, 6);
  ideas = list.map((p) => p.slug);
  return h('section', { class: 'likely' },
    titled(h('h2', { class: 'plain' }, 'Their best picks right now'), 'theirs'),
    h('ul', {}, list.map((p) => h('li', {}, button([face(p.slug, { size: 56 }), h('span', {}, p.name)], () => take(p.slug), 'tile', { 'aria-label': `They picked ${p.name}` })))),
    button('Why these?', () => openSheet('Why they might pick these', h('ul', { class: 'their-why' }, list.map((p) => h('li', {}, face(p.slug), h('div', {}, h('strong', {}, p.name), theirReasons(p).slice(0, 3).map((r) => h('p', {}, r))))))), 'quiet more'));
}

function picker(ranking = null) {
  const banning = draft.phase === 'bans', t = turn(draft);
  const gone = taken();
  const full = banning && draft.bans.length >= maxBans();
  const scores = ranking && !fixing ? new Map(ranking.ranked.map((p) => [p.slug, p.total])) : null;
  const names = brawlers.filter((b) => !gone.has(b)).sort(byName);
  let free = names;
  const order = () => { free = scores && sortBest ? [...names].sort((a, b) => (scores.get(b) ?? -99) - (scores.get(a) ?? -99)) : names; };
  order();
  const grid = h('div', { class: 'grid' });
  const note = h('p', { class: 'note', role: 'status' });
  // Typing searches everyone; the class buttons only narrow the list when nothing is typed.
  const matches = (q) => {
    if (!squash(q)) return role ? free.filter((b) => traits[b].role === role) : free;
    return several(q) ? findSeveral(q, free).found : search(q, free);
  };
  const several = (q) => /[,;]/.test(q) && !fixing && !looking && (banning || !draft.practice);
  const room = () => (banning ? maxBans() - draft.bans.length : 6 - draft.allies.length - draft.enemies.length);
  const draw = () => {
    const q = input.value.trim(), list = matches(q);
    grid.replaceChildren(...list.map((b, i) => button([face(b, { size: 48, lazy: i > 30 }), star(b), h('span', {}, pretty(b)), scores?.has(b) ? h('span', { class: `tile-score ${scores.get(b) >= 1 ? 'good' : scores.get(b) <= -1 ? 'poor' : ''}` }, pts(scores.get(b))) : null], () => (looking ? brawlerSheet(b) : take(b)), `tile${q && !i ? ' first' : ''}`, { disabled: full && !looking })));
    const hit = findBrawler(q).slug;
    if (several(q)) {
      const { unknown } = findSeveral(q, free), fit = list.slice(0, room());
      note.textContent = `${fit.length ? `${touch ? 'Done' : 'Enter'} adds ${fit.map(pretty).join(', ')}` : ''}${unknown.length ? `${fit.length ? '. ' : ''}Not found or already taken: ${unknown.join(', ')}` : ''}`;
    } else note.textContent = list.length ? (looking ? 'Tap anyone to see their info' : touch || full ? '' : q ? `Enter takes ${pretty(list[0])}` : ideas.length > 1 && !fixing ? `Keys 1 to ${Math.min(ideas.length, KEYS)} take the suggestions` : '') : hit && gone.has(hit) ? `${pretty(hit)} is already banned or picked` : `No brawler matches "${q}"`;
  };
  const input = h('input', { type: 'search', id: 'find', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', enterkeyhint: 'done', placeholder: full || fixing || (draft.practice && !banning) ? 'Type a few letters' : 'Type a name, or several with commas', disabled: full,
    on: { input: draw, keydown: (e) => { if (e.key !== 'Enter' || e.isComposing) return; e.preventDefault(); const l = matches(input.value.trim()); if (several(input.value)) { if (l.length) takeMany(l); } else if (input.value.trim() && l.length) { if (looking) brawlerSheet(l[0]); else take(l[0]); } } } });
  const info = button('Info', () => { looking = !looking; info.setAttribute('aria-pressed', String(looking)); draw(); }, 'role info', { 'aria-pressed': String(looking), title: 'Look someone up without picking them' });
  const sort = scores ? button('Best first', () => { sortBest = !sortBest; store.set('sort', sortBest ? 'best' : 'name'); sort.setAttribute('aria-pressed', String(sortBest)); order(); draw(); }, 'role', { 'aria-pressed': String(sortBest), title: 'Sort by score instead of by name' }) : null;
  const roles = h('div', { class: 'roles', role: 'group', 'aria-label': 'Show one class' }, ROLES.map(([k, label]) => button(label, (e) => {
    role = role === k ? null : k;
    for (const b of roles.children) b.setAttribute('aria-pressed', 'false');
    e.currentTarget.setAttribute('aria-pressed', String(role === k));
    input.value = ''; draw();
  }, 'role', { 'aria-pressed': String(role === k), disabled: full })));
  draw();
  const label = fixing ? `Who was it instead of ${pretty(draft[fixing.team][fixing.i])}?` : full ? (!draft.practice ? 'All six bans are in' : maxBans() === 1 ? 'Your ban is in' : 'Your three bans are in') : banning ? 'Add a ban' : t.mine ? (draft.practice && !draft.hint ? 'Make your pick' : mineNow() ? 'Picked someone else?' : 'Who did they pick?') : 'Who did they pick?';
  return h('section', { class: 'picker' }, h('div', { class: 'picker-head' }, h('label', { for: 'find' }, label), h('div', { class: 'picker-tools' }, sort, info)), fixing ? button('Keep it', () => { fixing = null; render(); }, 'quiet') : null, input, note, roles, grid);
}

const place = (n) => `${n}${[11, 12, 13].includes(n % 100) ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'}`;
function reviewPanel() {
  const list = review(engineState()), solo = list.filter((x) => x.mine), judged = solo.length ? solo : list;
  const near = judged.filter((x) => x.gap <= NEAR).length;
  const sum = solo.length ? { 'Best pick': 'You found the best pick', Great: 'Your pick was close to the best', Good: 'Your pick was good, with better around', Okay: 'Your pick was okay, with better around', Costly: 'Your pick cost your team a lot' }[solo[0].word]
    : `${near} of your 3 picks ${near === 1 ? 'was' : 'were'} close to the best`;
  const shown = draft.practice ? [...solo, ...list.filter((x) => !x.mine)] : list; // in practice your own pick comes first
  return h('div', { class: 'review' }, titled(h('h3', {}, sum), 'review'), shown.map((x) => h('details', { open: x.mine && solo.length > 0 },
    h('summary', {}, face(x.slug, { size: 52 }), h('div', {},
      h('p', {}, h('strong', {}, x.mine && solo.length ? `You (${pretty(x.slug)})` : pretty(x.slug)), ' ', h('span', { class: `mark ${x.gap <= NEAR ? 'good' : x.gap > 5 ? 'poor' : ''}` }, x.word)),
      h('p', { class: 'gist' }, x.place === 1 ? `Best of ${x.of} brawlers` : `${place(x.place)} best of ${x.of}, ${x.gap.toFixed(1)} behind ${pretty(x.best)}`)), whyTag()),
    pickReview(x))));
}
// One pick in full: what was good and bad about it, the best picks at that moment, and how it compares with the top one.
function pickReview(x) {
  const best = x.top[0], { good, bad } = explainChoice(x.pick, best, draft.map, x.later);
  const points = (title, list, cls) => (list.length ? h('div', { class: cls }, h('h4', {}, title), h('ul', {}, list.map((t) => h('li', {}, t)))) : null);
  const row = (p, n) => h('li', { class: p.slug === x.slug ? 'picked' : '' }, h('details', {},
    h('summary', {}, h('span', { class: 'nth' }, String(n)), face(p.slug, { size: 40 }), h('span', { class: 'who' }, p.name, p.slug === x.slug ? h('small', {}, x.mine ? 'Your pick' : 'Picked') : null), h('span', { class: 'score' }, pts(p.total)), whyTag()),
    partList(explainPick(p, x.then))));
  return h('div', { class: 'pick-review' },
    h('div', { class: 'points' }, points('Good', good, 'pros'), points('Bad', bad, 'cons')),
    h('h4', {}, 'Best picks at that point'),
    h('ol', { class: 'best-list' }, x.top.map((p, i) => row(p, i + 1)), x.top.some((p) => p.slug === x.slug) ? null : row(x.pick, x.place)),
    x.place > 1 ? [h('h4', {}, `${x.pick.name} against ${best.name}`), versusTable(x.pick, best, x.then)] : null);
}

// Who each of yours should look for and stay away from, from the same numbers as the table below it.
function gamePlan() {
  const rows = draft.allies.map((a, i) => {
    const vs = draft.enemies.map((e) => ({ e, d: versus(a, e, draft.map).d })).sort((x, y) => y.d - x.d);
    const go = vs[0].d > 1 ? vs[0].e : null, avoid = vs[2].d < -1 ? vs[2].e : null;
    const text = [go && `go for ${pretty(go)}`, avoid && `stay away from ${pretty(avoid)}`].filter(Boolean).join(', ') || 'no big wins or losses here';
    return h('li', {}, face(a), h('span', {}, h('strong', {}, seats(draft.side)[i] === draft.seat ? `You (${pretty(a)})` : pretty(a)), `: ${text}`));
  });
  return h('div', { class: 'plan' }, h('h3', {}, 'Game plan'), h('ul', {}, rows));
}

function finish() {
  const c = compare(engineState());
  const entry = entryFor(draft);
  const mark = (id, res) => { saveHistory(setResult(upsert(history, entry), id, res)); render(); };
  const saved = history.find((x) => x.id === draft.id) ?? { ...entry, result: null };
  const verdict = Math.abs(c.edge) < CLEAR ? 'This draft is about even' : c.edge > 0 ? 'Your draft looks better' : 'Their draft looks better';
  return h('section', { class: 'finish' },
    h('div', { class: 'finish-side' },
    titled(h('h2', {}, verdict), 'verdict'),
    h('p', {}, `Score ${pts(c.edge)}`),
    draft.practice ? null : h('div', { class: 'outcome' }, h('h3', {}, 'How did the match go?'),
      h('div', { class: 'outcome-row' }, resultButtons(saved, mark), account && !using && !saved.result ? button('Check my battles', () => sync({ ask: true }), 'quiet') : null),
      h('p', { class: 'gist' }, saved.auto ? 'Filled in from your battle log.' : forFriend() && !history.includes(saved) ? `This one is for ${friendName()}, so it isn't in your history. Mark a result to add it.` : account && !using && !saved.result ? 'Or play the match and come back, and this fills in by itself.' : ''),
      draft.shared || !history.includes(saved) ? null : h('p', { class: 'shared-note' }, h('span', {}, saved.pub ? "It's in everyone's drafts, without your name." : 'Only you can see this draft.'), button(saved.pub ? 'Take it down' : 'Show it to everyone', () => shareOne(saved, !saved.pub), 'quiet'))),
    reviewPanel()),
    h('div', { class: 'finish-side' },
    gamePlan(),
    titled(h('h3', { id: 'vs-title', class: 'vs-title' }, 'How each of yours does against each of theirs'), 'duels'),
    h('div', { class: 'scroll' }, h('table', { 'aria-labelledby': 'vs-title' },
      h('thead', {}, h('tr', {}, h('td', {}), draft.enemies.map((e) => h('th', { scope: 'col' }, face(e), h('span', {}, pretty(e)))))),
      h('tbody', {}, draft.allies.map((a) => h('tr', {}, h('th', { scope: 'row' }, face(a), h('span', {}, pretty(a))), draft.enemies.map((e) => {
        const d = versus(a, e, draft.map).d;
        return h('td', { class: d > 1 ? 'good' : d < -1 ? 'poor' : '' }, pts(d));
      }))))))),
    h('div', { class: 'next' }, draft.practice
      ? [button('Practice again', () => startPractice(), 'solid'), past.length ? button('Redo this pick', undo, 'quiet') : null, button('Same map again', () => startPractice(draft.map), 'quiet'), button('Real draft', () => newDraft(), 'quiet')]
      : [button('New draft', () => newDraft(), 'solid'), button('Same map again', () => newDraft(draft.map), 'quiet'), button('Share draft', share, 'quiet'), button('Copy as text', copyText, 'quiet'), button('Your drafts', historySheet, 'quiet')]));
}

// ---------- page ----------
function render() {
  $('history-open').hidden = !history.length;
  ideas = [];
  keepAwake();
  runBots();
  drawLens();
  {
    const t = turn(draft), live = draft.phase !== 'map' && !(draft.phase === 'picks' && t.done);
    const edge = live || draft.phase === 'map' ? 0 : compare(engineState()).edge;
    // Which way the board leans: to whoever is picking, and at the end to whoever drafted better.
    app.dataset.turn = draft.phase !== 'picks' ? 'none' : live ? (t.mine ? 'mine' : 'theirs') : Math.abs(edge) < CLEAR ? 'even' : edge > 0 ? 'ahead' : 'behind';
    $('dock').hidden = !live || botTurn(); $('dock-undo').disabled = !past.length;
  }
  if (draft.phase === 'map') { app.replaceChildren(mapScreen()); return; }
  const t = turn(draft);
  if (draft.phase === 'picks' && t.done) { app.replaceChildren(board(), h('div', { class: 'work single' }, fixing ? picker() : finish())); return; }
  const banning = draft.phase === 'bans', theirs = !banning && !t.mine;
  if (botTurn()) { app.replaceChildren(board(), h('div', { class: 'work single waiting' }, h('p', {}, t.mine ? 'Your team-mate is choosing.' : 'The other team is choosing.'))); return; }
  if (fixing) app.replaceChildren(board(), h('div', { class: 'work single' }, picker()));
  else {
    const ranking = !banning && t.mine ? suggest({ ...engineState(), skip: draft.skip }, showMore ? 15 : 5) : null;
    const blind = ranking && draft.practice && !draft.hint;
    const left = banning ? banIdeas() : blind ? guess() : ranking ? suggestions(ranking) : theirIdeas();
    app.replaceChildren(board(), h('div', { class: `work ${theirs ? 'single' : ''} ${banning ? 'banning' : ''}` }, left, picker(blind ? null : ranking)));
  }
  if (!touch) $('find')?.focus({ preventScroll: true });
}

// Phones dim the screen while you wait for the other team, so hold it awake during a draft.
let lock = null, locking = false;
async function keepAwake() {
  const want = touch && draft.phase !== 'map' && !turn(draft).done && document.visibilityState === 'visible';
  if (!want) { lock?.release().catch(() => {}); lock = null; return; }
  if (lock || locking || !navigator.wakeLock) return;
  locking = true;
  try { lock = await navigator.wakeLock.request('screen'); lock.addEventListener('release', () => { lock = null; }); } catch { /* battery saver says no */ }
  locking = false;
}

// ---------- account ----------
const PROBLEMS = {
  'no-player': 'No player has that tag. Check it and try again.', 'bad-tag': "That doesn't look like a player tag. They only use 0289PYLQGRJCUV.",
  'slow-down': 'Too many lookups. Wait a minute and try again.', maintenance: 'Brawl Stars is down for maintenance. Try again later.',
  'not-set-up': "Account lookup isn't switched on for this site yet.", 'key-refused': "Supercell didn't accept this site's API key.", 'key-address': "This site's API key is locked to a different address.",
};
let ticket = 0;
let lastTry = 0;
async function lookUp(tag) {
  try {
    const res = await fetch(`/api/player/${tag}`), raw = await res.json();
    if (!res.ok) throw new Error(raw.error);
    return { raw };
  } catch (e) { return { problem: PROBLEMS[e.message] ?? "Couldn't reach Brawl Stars. Try again in a moment." }; }
}
async function sync({ tag = account?.tag, ask = false } = {}) {
  if (!tag) return 'bad-tag';
  const mine = ++ticket;
  lastTry = Date.now();
  const { raw, problem } = await lookUp(tag);
  if (problem) { if (ask && mine === ticket) toast(problem); return problem; }
  if (mine !== ticket) return null; // disconnected, replaced or switched while waiting
  const old = account?.tag === tag ? account : null;
  if (!old) { view = 'me'; store.set('view', view); }
  const next = { ...readAccount(raw), before: account?.before ?? [...owned] };
  const had = old ? new Set(playable(old)) : null;
  // First time: everything at Power 11. After that only add new ones, so your own ticks stay put.
  owned = old ? new Set([...owned, ...(owned.size ? playable(next).filter((b) => !had.has(b)) : [])]) : new Set(playable(next));
  if (account && !old) dropImported();
  battles = mergeBattles(old ? battles : [], readBattles(raw));
  account = next; savePerson(); me = comfort(account, battles, friendName());
  const idle = () => { if (!$('find')?.value && !document.querySelector('dialog[open]')) render(); }; // never wipe a half-typed name
  if (using) { ownLabel(); idle(); return null; } // a friend's matches don't go in your history
  if (friends.some((f) => f.account.tag === tag)) { friends = friends.filter((f) => f.account.tag !== tag); store.set('friends', friends); } // it's yours now
  const found = notDeleted(matches(battles), gone).filter((m) => m.at > store.get('history-since', 0));
  const { list, filled, added } = applyMatches(history, found, (m) => compare({ ...m, bans: [], rank: rank || null }).edge);
  saveHistory(list.slice(0, KEEP));
  ownLabel();
  const now = history.find((x) => x.id === draft.id);
  if (!old) toast(`Connected to ${account.name}`);
  else if (filled && now?.auto) toast(now.result === 'won' ? 'You won that one. Saved.' : 'That one was a loss. Saved.');
  else if (ask) toast(added || filled ? 'Updated from your battles' : "That match isn't in your battle log yet");
  idle();
  return null;
}
const dropImported = () => saveHistory(history.filter((x) => !x.id.startsWith('log-')));
function disconnect() {
  ticket++;
  owned = new Set(account.before);
  account = null; battles = []; me = null;
  savePerson(); dropImported(); ownLabel(); render();
}
// Saves a friend's account next to yours. Returns what went wrong, or null.
async function addFriend(tag, stillHere) {
  if (tag === self.account?.tag) return "That's your own account, and it's already connected.";
  if (!friends.some((f) => f.account.tag === tag)) {
    if (friends.length >= MAX_FRIENDS) return `You can save ${MAX_FRIENDS} friends. Remove one first.`;
    const { raw, problem } = await lookUp(tag);
    if (problem) return problem;
    const found = { ...readAccount(raw), before: [] };
    friends = cleanFriends([...friends, { account: found, battles: readBattles(raw), owned: playable(found), favs: [], rank }], known, CHECKS, self.account?.tag);
    store.set('friends', friends);
    if (!stillHere()) { drawLens(); toast(`Added ${nameOf(found)}`); return null; }
  }
  $('sheet').close(); switchTo(tag);
  return null;
}
function removeFriend() {
  const tag = using, name = friendName(), i = friends.findIndex((f) => f.account.tag === tag), old = friends[i];
  ticket++; using = null; store.set('using', null);
  friends = friends.filter((f) => f.account.tag !== tag); store.set('friends', friends);
  load(self); rankMenu.set(rank); ownLabel(); leaving = true; roster.close(); render();
  toast(`Removed ${name}`, ['Undo', () => {
    friends = cleanFriends([...friends.slice(0, i), old, ...friends.slice(i)], known, CHECKS, self.account?.tag); store.set('friends', friends);
    if (friends.some((f) => f.account.tag === tag)) switchTo(tag);
  }]);
}
// The box for a player tag, for your own account and for a friend's.
function tagForm(action, note, act) {
  const input = h('input', { id: 'tag', type: 'text', autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false', maxlength: 20, placeholder: '#', 'aria-describedby': 'tag-help' });
  const go = h('button', { class: 'solid' }, action);
  return h('form', { class: 'tag-form', on: { submit: async (e) => {
    e.preventDefault();
    const tag = cleanTag(input.value);
    if (!tag) { note.textContent = PROBLEMS['bad-tag']; input.focus(); return; }
    go.disabled = true; note.textContent = 'Looking it up';
    const problem = await act(tag, () => input.isConnected && input.closest('dialog').open);
    go.disabled = false; note.textContent = problem ?? '';
  } } }, h('label', { for: 'tag' }, 'Player tag'), h('div', { class: 'tag-row' }, input, go));
}
const TAG_HELP = "There's no password, and this site will never ask for one. The tag goes to Supercell through RoyaleAPI's proxy and is saved only in this browser.";
function friendSheet() {
  leaving = roster.open; roster.close(); $('account').replaceChildren(); // two boxes for a tag would share one label
  const note = h('p', { class: 'account-note', role: 'status' });
  openSheet("Add a friend's account", h('p', {}, 'Get picks for their brawlers and how well they play them, in real drafts and in practice. Their name then shows at the top, next to yours.'),
    tagForm('Add', note, addFriend), note, h('p', { id: 'tag-help', class: 'gist' }, `It's under their name on their in-game profile. ${TAG_HELP}`));
  if (!touch) $('tag').focus();
}
// Matches only show up after they end, so look when you come back to the page.
const refreshIfOld = (age) => { if (account && Date.now() - Math.max(account.at, lastTry) > age) sync(); };
document.addEventListener('visibilitychange', () => { keepAwake(); if (document.visibilityState === 'visible') { refreshIfOld(2 * 60e3); publish(); } });

function openShared() {
  if (!location.hash) return;
  const d = fromHash(location.hash, known);
  window.history.replaceState(null, '', location.pathname);
  if (!d) { toast("That draft link doesn't work"); return; }
  if (draft.phase !== 'map') past.push(draft);
  future = [];
  put({ ...fresh(), ...d, shared: true });
}

$('built').textContent = new Date(`${stats.built}T12:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
$('friend-add').addEventListener('click', friendSheet);
$('history-open').addEventListener('click', () => { lastGone = null; historyShow = 'all'; historySheet(); });
let installer = null;
addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installer = e; $('install').hidden = false; });
addEventListener('appinstalled', () => { $('install').hidden = true; });
$('install').addEventListener('click', () => installer?.prompt());
$('tiers-open').addEventListener('click', () => tierSheet());
$('lens').addEventListener('change', (e) => {
  const keyboard = e.target.matches(':focus-visible');
  if (e.target.value === 'all') setView('all'); else switchTo(e.target.value === 'me' ? null : e.target.value);
  if (keyboard && !document.querySelector('dialog[open]')) $('lens').querySelector(':checked').focus();
});
$('dock-undo').addEventListener('click', undo);
$('dock-tiers').addEventListener('click', () => tierSheet());
$('dock-find').addEventListener('click', () => { const box = $('find'); if (!box) return; box.closest('.picker').scrollIntoView({ block: 'start' }); box.focus({ preventScroll: true }); });
{
  const use = (t) => { if (t === 'auto') delete document.documentElement.dataset.theme; else document.documentElement.dataset.theme = t; };
  const saved = ['light', 'dark'].includes(store.get('theme', 'auto')) ? store.get('theme', 'auto') : 'auto';
  use(saved);
  $('theme-at').replaceWith(menu({ id: 'theme', label: 'Colours', value: saved, pick: (t) => { store.set('theme', t); use(t); },
    groups: [{ list: [['auto', 'Same as my device'], ['light', 'Light'], ['dark', 'Dark']].map(([value, text]) => ({ value, text, art: () => h('i', { class: `swatch swatch-${value}`, 'aria-hidden': 'true' }) })) }] }));
}
const SHORTCUTS = [['Any letter', 'Search for a brawler or map'], ['Enter', 'Take the first result'], [',', 'Put it between names to add several at once'], ['1 to 6', 'Take a suggestion'], ['0', 'Switch between the account and in general'], ['Ctrl or Cmd + Z', 'Undo'], ['Ctrl or Cmd + Shift + Z', 'Redo'], ['Esc', 'Close a window, or stop swapping a pick'], ['?', 'Show this list']];
const shortcuts = () => openSheet('Keyboard shortcuts', h('dl', { class: 'keys' }, SHORTCUTS.map(([k, what]) => h('div', {}, h('dt', {}, h('kbd', {}, k)), h('dd', {}, what)))));
$('home').addEventListener('click', (e) => { if (e.metaKey || e.ctrlKey || e.shiftKey) return; e.preventDefault(); goHome(); });
$('keys-open').hidden = touch;
$('keys-open').addEventListener('click', shortcuts);
addEventListener('hashchange', openShared);
addEventListener('keydown', (e) => {
  const tierBox = $('sheet').open ? $('tier-find') : null;
  if (tierBox && /^[a-z]$/i.test(e.key) && !e.metaKey && !e.ctrlKey && !e.altKey && e.target !== tierBox) { tierBox.focus({ preventScroll: true }); return; }
  const box = $('find') ?? $('find-map'), plain = !e.metaKey && !e.ctrlKey && !e.altKey && !document.querySelector('dialog[open]') && !e.target.matches?.('textarea');
  if (plain && !box?.value && !e.repeat) {
    if (e.key === '?') { e.preventDefault(); shortcuts(); return; }
    if (e.key === '0' && hasMine()) { e.preventDefault(); setView(isMine() ? 'all' : 'me'); return; }
  }
  // Typing goes to the search box wherever you are. A space still presses the button you're on.
  if (plain && /^[a-z]$/i.test(e.key) && box && !box.disabled && document.activeElement !== box) box.focus({ preventScroll: true });
  if (/^[1-6]$/.test(e.key) && !e.metaKey && !e.ctrlKey && !e.altKey && !e.repeat && !fixing && !document.querySelector('dialog[open]') && !$('find')?.value) {
    const pick = ideas[e.key - 1];
    if (pick) { e.preventDefault(); take(pick); }
    return;
  }
  if (e.key === 'Escape' && fixing && !document.querySelector('dialog[open]')) { fixing = null; render(); return; }
  const key = e.key.toLowerCase();
  if (!['z', 'y'].includes(key) || !(e.metaKey || e.ctrlKey) || document.querySelector('dialog[open]')) return;
  if (e.target.matches?.('input[type=search]') && e.target.value) return; // let it undo typing
  const again = key === 'y' || e.shiftKey;
  if ((again ? future : past).length) { e.preventDefault(); (again ? redo : undo)(); }
});
for (const d of document.querySelectorAll('dialog')) d.addEventListener('click', (e) => { if (e.target === d) d.close(); });

const roster = $('roster');
let leaving = false; // the window closes because something else was chosen in it
const boxes = () => [...$('roster-list').querySelectorAll('input')];
const ticked = () => boxes().filter((i) => i.checked).map((i) => i.value);
const shownBoxes = () => boxes().filter((i) => !i.closest('label').hidden);
function countTicks() {
  const on = ticked().length, some = shownBoxes().length < boxes().length;
  $('roster-count').textContent = on ? `${on} ticked` : 'None ticked';
  $('roster-all').textContent = some ? 'Tick these' : 'Tick all'; $('roster-clear').textContent = some ? 'Untick these' : 'Untick all';
}
const ownLabel = () => { $('roster-open').textContent = account ? account.name || 'Your account' : owned.size ? `My brawlers (${owned.size})` : matchMedia('(max-width: 36rem)').matches ? 'Connect' : 'Connect account'; };
const ago = (t) => { const m = Math.round((Date.now() - t) / 60e3); return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : new Date(t).toLocaleDateString(); };
function rosterList() {
  $('roster-note').textContent = account
    ? `Ranked needs Power ${RANKED_POWER}, so those are ticked. Also tick this season's free brawlers, and untick any ${using ? 'they never play' : 'you never want to play'}.`
    : 'Tick the ones you can play in Ranked. Suggestions for your pick will only use those. Tick none to see everyone.';
  $('roster-list').replaceChildren(...Object.keys(stats.overall).sort(byName).map((b) => {
    const p = account && (account.brawlers[b]?.power ?? 0);
    return h('label', {}, h('input', { type: 'checkbox', value: b, checked: owned.has(b) }), face(b, { size: 40, lazy: true }), h('span', {}, pretty(b), account && p < RANKED_POWER ? h('small', {}, p ? `Power ${p}` : 'Not unlocked') : null));
  }));
  $('roster-find').value = ''; $('roster-none').textContent = '';
  countTicks();
}
function accountPanel(message = '') {
  const note = h('p', { class: 'account-note', role: 'status' }, message);
  $('roster-title').textContent = `${whose('Your')} account`;
  $('roster-can').textContent = `Brawlers ${friendName() ?? 'you'} can play`;
  if (!account) {
    $('account').replaceChildren(tagForm('Connect', note, async (tag) => {
      const problem = await sync({ tag });
      if (!problem && account) { accountPanel(playable(account).length ? '' : `You have no Power ${RANKED_POWER} brawlers yet, so suggestions use everyone.`); rosterList(); render(); }
      return problem;
    }), note, h('p', { id: 'tag-help', class: 'gist' }, `It's under your name on your in-game profile. ${TAG_HELP}`), h('div', { class: 'account-actions' }, button("Add a friend's account", friendSheet, 'quiet')));
    return;
  }
  const games = Object.entries(tally(battles)).filter(([, g]) => g.played >= 3).sort((a, b) => b[1].played - a[1].played).slice(0, 5);
  const upgrades = worthUpgrading(account, rank || null);
  const update = button('Update now', async () => { update.disabled = true; note.textContent = 'Updating'; const problem = await sync(); accountPanel(problem ?? ''); if (!problem) { rosterList(); render(); } }, 'quiet');
  $('account').replaceChildren(...[
    h('p', { class: 'account-name' }, h('strong', {}, account.name), h('span', { class: 'gist' }, `#${account.tag}`)),
    h('p', {}, `${account.trophies.toLocaleString('en-US')} trophies, ${playable(account).length} brawlers at Power ${RANKED_POWER}. Updated ${ago(account.at)}.`),
    games.length ? h('div', {}, h('h3', {}, 'Most played lately'), h('ul', { class: 'lately' }, games.map(([b, g]) => h('li', {}, face(b, { size: 40 }), h('span', {}, pretty(b)), h('span', { class: 'gist' }, `won ${g.won} of ${g.played}`))))) : null,
    upgrades.length ? h('div', {}, h('h3', {}, using ? 'Worth upgrading next for them' : 'Worth upgrading next'), h('ul', { class: 'lately' }, upgrades.map((u) => h('li', {}, face(u.slug, { size: 40 }), h('span', {}, pretty(u.slug)), h('span', { class: 'gist' }, `${u.tier} tier, ${u.power ? `Power ${u.power}` : 'not unlocked'}`))))) : null,
    h('div', { class: 'account-actions' }, update, using ? button('Remove', removeFriend, 'quiet') : button('Disconnect', () => { disconnect(); accountPanel(); rosterList(); }, 'quiet'), button('Add a friend', friendSheet, 'quiet')), note].filter(Boolean));
}
$('backup-save').addEventListener('click', () => {
  savePerson();
  const link = h('a', { href: URL.createObjectURL(new Blob([pack({ ...self, friends, view, history, notes, since: store.get('history-since', 0) })], { type: 'application/json' })), download: 'pick-prophet-backup.json' });
  link.click(); setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
});
$('backup-load').addEventListener('change', async (e) => {
  const file = e.target.files[0], note = $('backup-note');
  e.target.value = '';
  if (!file) return;
  const d = file.size < 3e6 ? unpack(await file.text().catch(() => ''), known, CHECKS) : null;
  if (!d) { note.textContent = "That isn't a Pick Prophet backup."; return; }
  if (!await ask('Load this backup?', "It replaces your brawlers, rank and account here. Your drafts and friends are kept, and the backup's are added.", 'Load', 'solid')) return;
  ticket++; // drop any lookup still on its way
  using = null; store.set('using', null);
  view = d.view; store.set('view', view); store.set('history-since', Math.max(d.since, store.get('history-since', 0)));
  load({ ...d, favs: d.favs ?? self.favs }); savePerson();
  friends = cleanFriends([...d.friends, ...friends], known, CHECKS, account?.tag); store.set('friends', friends);
  notes = { ...notes, ...d.notes }; store.set('notes', notes);
  // The other device already sent its shared drafts, so only changes go out from here.
  const extra = sharing ? d.history : d.history.map(withoutKey);
  sent = { ...alreadySent(extra), ...sent }; saveSent();
  saveHistory(join(history, extra).slice(0, KEEP));
  rankMenu.set(rank); ownLabel(); accountPanel(); rosterList(); render();
  note.textContent = `Loaded ${d.owned.length} brawler${d.owned.length === 1 ? '' : 's'} and ${d.history.length} draft${d.history.length === 1 ? '' : 's'}.`;
});
function openRoster(message = '') {
  $('backup-note').textContent = '';
  accountPanel(message); rosterList();
  roster.returnValue = '';
  roster.showModal();
  roster.scrollTop = 0;
}
$('roster-open').addEventListener('click', () => { wantsMine = false; openRoster(); });
for (const [id, on] of [['roster-all', true], ['roster-clear', false]]) $(id).addEventListener('click', () => { for (const i of shownBoxes()) i.checked = on; countTicks(); });
$('roster-list').addEventListener('change', countTicks);
$('roster-find').addEventListener('input', (e) => {
  const q = e.target.value.trim(), hits = q ? new Set(search(q, boxes().map((i) => i.value))) : null;
  for (const i of boxes()) i.closest('label').hidden = !!hits && !hits.has(i.value);
  $('roster-none').textContent = hits && !hits.size ? `No brawler matches "${q}"` : '';
  countTicks();
});
// Enter ticks the best match, so you can type name after name.
$('roster-find').addEventListener('keydown', (e) => {
  if (e.key !== 'Enter' || e.isComposing) return;
  e.preventDefault(); // it would close the window
  const best = e.target.value.trim() ? search(e.target.value.trim(), boxes().map((i) => i.value))[0] : null, box = boxes().find((i) => i.value === best);
  if (box) { box.checked = !box.checked; countTicks(); e.target.select(); }
});
roster.addEventListener('close', () => {
  const asked = wantsMine, had = hasMine();
  wantsMine = false;
  const now = ticked(), who = using, changed = now.length !== owned.size || now.some((b) => !owned.has(b));
  const save = () => {
    if (using !== who) return; // that was someone else's list
    owned = new Set(now);
    savePerson(); ownLabel();
    if (hasMine() && (asked || !had)) { view = 'me'; store.set('view', view); }
    render();
  };
  if (roster.returnValue === 'save') save();
  else if (changed && !leaving) toast("Your ticks weren't saved", ['Save them', save]);
  leaving = false;
});
ownLabel();
render();
openShared();
publish();
// Use the quiet moments while you look for your map: work out matchups and fetch the first faces.
{
  const todo = [...brawlers], soon = window.requestIdleCallback ?? ((f) => setTimeout(() => f({ timeRemaining: () => 0 }), 40));
  const step = (time) => { do prepare(todo.pop()); while (todo.length && time.timeRemaining() > 4); if (todo.length) soon(step); };
  soon(step);
  if (draft.phase === 'map' && !navigator.connection?.saveData) addEventListener('load', () => soon(() => { for (const b of [...brawlers].sort(byName).slice(0, 24)) new Image().src = `/img/brawlers/${b}.png`; }));
}
refreshIfOld(10 * 60e3);
