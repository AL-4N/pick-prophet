import { stats, traits, mapInfo, pastMaps, brawlers, pretty } from './src/data.mjs';
import { suggest, suggestBans, rankAll, scorePick, compare, prepare, turn, versus, seats, yours, ORDER } from './src/engine.mjs';
import { tiers, bestOf, bestMaps, bestTrios, review, hindsight, lessons, flip, botPick, botBans, project, guard, swapSides, worthUpgrading, TELLING, CLOSE as NEAR } from './src/coach.mjs';
import { realMatchup } from './src/matchups.mjs';
import { explainPick, explainLead, explainGap, explainBan, explainChoice, theirReasons, playerOf } from './src/explain.mjs';
import { buildFor } from './src/builds.mjs';
import { CREW, STRANGER, bestFor, blend, bestPair } from './src/crew.mjs';
import { helpTexts, freshness } from './src/help.mjs';
import { pack, unpack, join, cleanNotes, NOTE } from './backup.mjs';
import { cleanPerson, cleanFriends, nameOf, MAX_FRIENDS } from './people.mjs';
import { findBrawler, findMap, findSeveral } from './src/names.mjs';
import { h, button, pts, face, mapPicture, store } from './ui.mjs';
import { menu, more } from './menu.mjs';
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
const fresh = () => ({ id: newId(), phase: 'map', map: null, side: 'first', seat: null, practice: false, hint: false, skip: [], bans: [], allies: [], enemies: [], by: [] });
function restore(d) {
  const ok = d && d.map && fromHash(toHash({ side: 'first', bans: [], allies: [], enemies: [], ...d }), known);
  return ok ? { ...ok, id: typeof d.id === 'string' ? d.id : newId(), shared: d.shared === true, practice: d.practice === true, hint: d.hint === true, skip: [d.skip ?? []].flat().filter((b) => brawlers.includes(b)), seat: seats(ok.side).includes(d.seat) ? d.seat : null, by: [d.by ?? []].flat().slice(0, 3).map((x) => (typeof x === 'string' ? x : null)), phase: d.phase === 'bans' && !ok.allies.length && !ok.enemies.length ? 'bans' : 'picks' } : null;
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
let view = ['all', 'team'].includes(store.get('view', 'me')) ? store.get('view', 'me') : 'me'; // picks for that account, for a team of friends, or in general
if (view === 'team' && using) { using = null; load(self); } // a team always includes your own account
let crew = [store.get('crew', [])].flat(); // who's on that team: 'me' and friends' tags
let sortBest = store.get('sort', 'best') === 'best';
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
let lastView = view === 'all' ? 'me' : view; // what 0 switches back to
let finding = false;   // on a phone, the list of every brawler covers the screen
let homeTab = 'maps';

const hasMine = () => owned.size > 0 || !!me;
// The team: what you chose, or everyone if there are only two or three of you.
function crewIds() {
  const all = ['me', ...friends.map((f) => f.account.tag)], kept = crew.filter((id) => all.includes(id)).slice(0, CREW);
  return kept.length >= 2 ? kept : all.length <= CREW ? all : [];
}
const isTeam = () => view === 'team' && crewIds().length >= 2;
const isMine = () => view !== 'all' && !isTeam() && hasMine();
const people = new WeakMap(); // so a friend's numbers are only worked out again when their account changes
function person(id) {
  if (id === 'me') return { id, who: null, owned: owned.size ? owned : null, me };
  const f = friends.find((x) => x.account.tag === id), name = nameOf(f.account);
  if (!people.has(f)) people.set(f, { id, who: name, owned: f.owned.length ? new Set(f.owned) : null, me: comfort(f.account, f.battles, name) });
  return people.get(f);
}
const nameFor = (id) => (id === 'me' ? 'You' : id === 'other' ? 'Someone else' : nameOf(friends.find((f) => f.account.tag === id).account));
// draft.by says who makes your team's first, second and third pick. Empty means it isn't decided.
const byAt = (d, k) => { const id = d.by?.[k]; return id && (id === 'other' || crewIds().includes(id)) ? id : null; };
const setBy = (d, k, id) => { d.by = [0, 1, 2].map((i) => (i === k ? id : d.by?.[i] ?? null)); };
function peopleFor(k, d = draft) {
  const set = byAt(d, k);
  if (set) return [set === 'other' ? STRANGER : person(set)];
  const busy = [0, 1, 2].filter((i) => i !== k).map((i) => byAt(d, i)), left = crewIds().filter((id) => !busy.includes(id));
  return left.length ? left.map(person) : [STRANGER];
}
// Notes who made this pick: whoever you said, or whoever plays that brawler best.
function sign(d, slug) {
  const k = d.allies.length;
  if (isTeam() && !byAt(d, k)) { const p = bestFor(slug, peopleFor(k, d)); setBy(d, k, p && p !== STRANGER ? p.id : null); }
}
const forFriend = () => using !== null && isMine(); // trying out a friend's account
const lensNow = () => (isTeam() ? 'team' : isMine() ? 'me' : 'all');
function engineState(as = lensNow()) {
  const base = { ...draft, rank: rank || null, skip: null };
  if (as !== 'team') return { ...base, who: friendName(), ...personal(as === 'me', owned, me) };
  const each = (k) => ({ who: null, ...blend(peopleFor(k), brawlers) });
  return { ...base, seat: null, ...each(draft.allies.length), each };
}
// Who bans should protect: your favourites, or your top brawlers if you haven't chosen any.
const protect = () => (isTeam() ? new Set(crewIds().flatMap((id) => { const f = friends.find((x) => x.account.tag === id), a = f ? f.account : account, l = f ? f.favs : [...favs]; return (l.length ? l : a ? mains(a) : []).slice(0, 4); })) : hasMine() && !isMine() ? new Set() : favs.size ? favs : new Set(isMine() && account ? mains(account) : []));
function put(next) {
  const theirs = draft.phase === 'picks' && !turn(draft).mine;
  draft = next; showMore = false; fixing = null; practising = false; looking = false;
  // Keep the list open while there's more to enter: the rest of the bans, or their second pick in a row.
  finding = finding && (draft.phase === 'bans' ? draft.bans.length < maxBans() : theirs && !turn(draft).done && !turn(draft).mine);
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
  if (next === 'me' && !hasMine()) { wantsMine = true; render(); openRoster("Connect your account or tick the brawlers you can play."); return; }
  view = next; if (view !== 'all') lastView = view;
  store.set('view', view); showMore = false; render();
  toast(`Picks for ${view === 'team' ? listNames([...crewIds().filter((id) => id !== 'me').map(nameFor), ...(crewIds().includes('me') ? ['You'] : [])]) : view === 'me' ? friendName() ?? 'you' : 'anyone'}`);
}
const listNames = (l) => l.map((n, i) => (i && n === 'You' ? 'you' : n)).join(', ').replace(/, ([^,]*)$/, ' and $1');
// Picks for you and friends together. Each pick then says who should take it.
function teamView() {
  if (using) { savePerson(); ticket++; using = null; store.set('using', null); load(self); rankMenu.set(rank); ownLabel(); }
  if (crewIds().length < 2) { drawLens(); crewSheet(); return; }
  const k = seats(draft.side).indexOf(draft.seat);
  if (k >= 0 && !draft.by?.includes('me') && crewIds().includes('me')) { setBy(draft, k, 'me'); store.set('draft', draft); }
  setView('team'); refreshFriends();
}
function crewSheet() {
  const on = new Set(crewIds()), all = ['me', ...friends.map((f) => f.account.tag)], go = button('Use this team', () => { crew = all.filter((id) => on.has(id)); store.set('crew', crew); $('sheet').close(); teamView(); }, 'solid');
  const rows = all.map((id) => h('label', {}, h('input', { type: 'checkbox', checked: on.has(id), on: { change: (e) => { if (e.target.checked) on.add(id); else on.delete(id); draw(); } } }), h('span', {}, nameFor(id))));
  const draw = () => { go.disabled = on.size < 2; for (const r of rows) { const i = r.firstChild; i.disabled = !i.checked && on.size >= CREW; } };
  draw();
  openSheet("Who's on your team?", h('p', {}, 'Choose two or three.'), h('div', { class: 'crew' }, rows), h('div', { class: 'acts' }, go, button('Add a friend', friendSheet, 'quiet')));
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
    if (friends.length) [...lens.querySelectorAll('label')].at(-1).before(h('label', { class: 'friend' }, h('input', { type: 'radio', name: 'lens', value: 'team' }), h('span', { title: 'Picks for you and your friends together' }, 'Team')));
    [...lens.querySelectorAll('label')].at(0).after(...friends.map((f) => h('label', { class: 'friend' }, h('input', { type: 'radio', name: 'lens', value: f.account.tag }), h('span', { title: nameOf(f.account) }, h('b', {}, nameOf(f.account))))));
    lens.classList.toggle('many', friends.length > 0); $('friend-add').hidden = !friends.length;
  }
  $('lens-me').textContent = self.account || !self.owned.length ? 'My account' : 'My brawlers';
  for (const i of lens.querySelectorAll('input')) i.checked = i.value === (isTeam() ? 'team' : isMine() ? using ?? 'me' : 'all');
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
const counts = () => !draft.shared && !draft.practice && ((!forFriend() && !(isTeam() && !crewIds().includes('me'))) || history.some((x) => x.id === draft.id)); // does this draft belong in your history?
const botTurn = () => { const t = turn(draft); return draft.practice && draft.phase === 'picks' && !t.done && !(t.mine && mineNow()); };
function startPractice(map = pool[Math.floor(Math.random() * pool.length)]) {
  const side = Math.random() < 0.5 ? 'first' : 'second';
  change((d) => Object.assign(d, fresh(), { shared: false, practice: true, map, phase: 'bans', side, seat: isTeam() ? null : seats(side)[Math.floor(Math.random() * 3)] }));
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
  change((d) => { if (t.mine) sign(d, slug); (t.mine ? d.allies : d.enemies).push(slug); });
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
      if (t.done) continue;
      if (t.mine) sign(d, b);
      (t.mine ? d.allies : d.enemies).push(b);
    }
  });
  if (draft.phase === 'picks' && turn(draft).done && counts()) saveDraft();
}
const entryFor = (d) => ({ id: d.id, at: history.find((x) => x.id === d.id)?.at ?? Date.now(), map: d.map, side: d.side, allies: d.allies, enemies: d.enemies, bans: d.bans, rank, edge: +compare(engineState()).edge.toFixed(1), me: forFriend() ? history.find((x) => x.id === d.id)?.me : d.allies[isTeam() ? [0, 1, 2].findIndex((k) => byAt(d, k) === 'me') : seats(d.side).indexOf(d.seat)] });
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
  toast(on ? 'New drafts will show up here' : 'Taken down. New drafts stay on this device');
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
    h('div', { class: 'home-tiers-head' }, h('h2', { class: 'sr' }, "Everyone's drafts"), titled(shareBox(() => draw(state)), 'feed'), feed.list.length ? button('See all', () => feedSheet(), 'quiet') : ''),
    feed.list.length ? h('ul', { class: 'feed' }, feed.list.slice(0, 8).map(feedRow)) : h('p', { class: 'note', role: 'status' }, FEED_SAYS[state]),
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
  const was = $('sheet').scrollTop; // Back returns to this spot
  $('sheet-title').textContent = title;
  $('sheet-body').replaceChildren(...[back && button('Back', () => { back(); $('sheet').scrollTop = was; }, 'quiet back'), ...body.flat()].filter(Boolean));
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
    next ? h('p', { class: 'lead-line' }, explainLead(p, next, playerOf(p, engineState()))) : null,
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
    h('p', {}, `Tap the brawlers ${using ? `${friendName()} likes` : 'you like'} to play. Ban ideas then include whoever beats them.`),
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
    h('p', { class: 'lead-line' }, explainGap(a, b, playerOf(a, s))),
    versusTable(a, b, s),
    h('div', { class: 'acts' }, pick(a), pick(b)),
    h('p', { class: 'swap-with' }, h('span', { 'aria-hidden': 'true' }, `Compare ${a.name} with`), other));
}
function mapSheet(map, back = null) {
  const again = () => mapSheet(map, back);
  const info = mapInfo(map), top = Object.entries(info.top).filter(([, s]) => s.games >= ENOUGH).sort((a, b) => b[1].wr - a[1].wr);
  const start = (isMine() || isTeam()) && stats.maps[map] ? rankAll({ ...engineState(), ...(isTeam() ? blend(crewIds().map(person), brawlers) : {}), map, side: 'first', seat: null, bans: [], allies: [], enemies: [] }).slice(0, 5) : [];
  const note = h('textarea', { id: 'map-note', rows: 2, maxlength: NOTE, placeholder: 'A comp that works, who to ban, where to stand', on: { change: () => {
    notes = cleanNotes({ ...notes, [map]: note.value }, known.maps); store.set('notes', notes);
    if (!$('find')?.value) render(); // never wipe a half-typed name
  } } }, notes[map] ?? '');
  sheetFrom(back, pretty(map), h('div', { class: 'mapsheet' }, mapPicture(map),
    h('div', {}, h('p', {}, pretty(info.mode)),
      h('label', { for: 'map-note', class: 'note-label' }, 'Your note for this map'), note,
      start.length ? [h('h3', {}, `${isTeam() ? "Your team's" : whose('Your')} best brawlers here`), h('ul', { class: 'who-list' }, start.map((p) => h('li', {}, button([face(p.slug), h('span', {}, p.name), isTeam() ? h('small', {}, nameFor(p.me.by)) : null, h('span', { class: `tile-score ${p.total >= 1 ? 'good' : p.total <= -1 ? 'poor' : ''}` }, pts(p.total))], () => brawlerSheet(p.slug, again), 'tile'))))] : null,
      h('h3', {}, `Highest win rates here (${ENOUGH}+ games)`),
      !top.length ? h('p', { class: 'gist' }, stats.maps[map] ? 'Not enough games here yet.' : "This map isn't in Ranked right now.") : null,
      h('ol', { class: 'tops' }, top.map(([b, s]) => h('li', {}, face(b, { size: 36 }), h('span', { class: 'who' }, pretty(b)), h('span', { class: 'score' }, `${s.wr.toFixed(1)}%`), h('span', { class: 'gist' }, `${s.games.toLocaleString('en-US')} games`)))),
      info.trios.length ? [h('h3', {}, 'Best trios here'),
      h('ul', { class: 'trios' }, bestTrios(map).map((t) => h('li', {}, t.team.map((b) => face(b, { size: 36, label: true })), h('span', { class: 'score' }, `${t.wr.toFixed(0)}%`), h('span', { class: 'gist' }, `${t.games.toLocaleString('en-US')} games`))))] : null,
      stats.maps[map] ? button('Full tier list', () => tierSheet(map, again), 'quiet more') : null)));
}
let tierRole = null, tierMine = false, tierFull = true;
const LISTS = stats.lists?.from ?? [];
const shortDay = (d) => new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'long' });
const tierTile = (x, back) => h('li', { 'data-b': x.slug }, button([face(x.slug, { size: 44, lazy: true }), h('span', {}, pretty(x.slug))], () => brawlerSheet(x.slug, back), 'tile', { title: pretty(x.slug) }));
const tierOf = (slug) => tiers('all', rank || null).find((t) => t.list.some((x) => x.slug === slug)).name;
const mini = (b) => [face(b, { size: 28, lazy: true }), pretty(b)];
// Best counter, best target, best team-mate, best map and best mode
function bestList(slug) {
  const b = bestOf(slug), row = (name, value) => (value ? h('div', {}, h('dt', {}, name), h('dd', {}, value)) : null);
  return h('dl', { class: 'bests' }, row('Best counter', b.counter && mini(b.counter.slug)), row('Best against', b.prey && mini(b.prey.slug)), row('Best with', b.mate && mini(b.mate.slug)), row('Best map', pretty(b.map)), row('Best mode', pretty(b.mode)));
}
// Everyone at a glance. The window behind the button has each brawler's best counter, team-mate, map and mode.
function tierPreview() {
  return h('section', { class: 'home-tiers' },
    h('div', { class: 'home-tiers-head' }, h('h2', { class: 'sr' }, 'Tier list'), h('p', { class: 'gist' }, LISTS.length ? `Average of ${LISTS.length} Ranked tier lists${rank ? ', for your rank' : ''}` : 'Strongest in Ranked'), button('Show details', () => { tierFull = true; tierSheet('all'); }, 'quiet')),
    tiers('all', rank || null).filter((t) => t.list.length).map((t) => h('div', { class: `tier tier-${t.name}` }, h('h3', {}, t.name), h('ul', {}, t.list.map((x) => tierTile(x, null))))));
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
    h('p', { class: 'gist' }, map !== 'all' ? ['Ranked by how each brawler does there, from ', h('a', { href: 'https://brawlzone.net/ranked', target: '_blank', rel: 'noopener' }, 'BrawlZone'), ...(stats.here ? [' and ', h('a', { href: stats.here.from.url, target: '_blank', rel: 'noopener' }, stats.here.from.name)] : []), '.']
      : LISTS.length ? ['The average of ', ...LISTS.flatMap((l, i) => [i ? (i === LISTS.length - 1 ? ' and ' : ', ') : '', h('a', { href: l.url, target: '_blank', rel: 'noopener' }, l.name), l.weight > 1 ? ' (counts twice)' : null]), `, from Ranked games between ${shortDay(`${stats.lists.since}T12:00`)} and ${shortDay(stats.lists.at)}.`] : "Based on this site's own scores."));
}
// What owners choose, with the other option when it wins more.
function buildTable(slug, mine) {
  const b = buildFor(slug, mine);
  if (!b) return null;
  const one = (name, x) => h('div', {}, h('dt', {}, name), h('dd', {}, h('strong', {}, x.name), h('span', { class: 'gist' }, `${x.share}% buy it first${x.rival ? `. ${x.rival.name} owners win ${x.rival.edge.toFixed(0)} points more` : ''}`)));
  return h('section', {}, h('h3', {}, 'Build'), h('dl', { class: 'build-list' }, one('Star Power', b.sp), one('Gadget', b.gadget),
    h('div', {}, h('dt', {}, 'Gears'), h('dd', {}, h('strong', {}, listNames(b.gears.map((g) => g.name))), h('span', { class: 'gist' }, `${b.gears.map((g) => `${g.share}%`).join(' and ')} of owners have them`)))),
    b.missing.length ? h('p', { class: 'lacks' }, `${friendName() ?? 'You'} ${using ? "doesn't" : "don't"} have ${listNames(b.missing)} yet.`) : null);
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
      traits[slug].conf === 0 ? h('p', { class: 'gist' }, 'New, so some of its strengths are guessed from its class.') : null,
      h('p', {}, all ? `${tierOf(slug)} tier. Wins ${all.wr.toFixed(1)}%, picked ${all.pick.toFixed(1)}%, banned ${all.ban.toFixed(0)}%.` : 'Too new for Ranked stats.'),
      mine ? h('p', { class: 'gist' }, `${friendName() ? `${friendName()}'s` : 'Yours'} is Power ${mine.power}, best ${mine.best.toLocaleString('en-US')} trophies.`) : null,
      all ? button(favs.has(slug) ? '★ Favourite' : 'Add to favourites', () => { const next = new Set(favs); if (!next.delete(slug)) next.add(slug); setFavs(next); again(); }, `quiet ${favs.has(slug) ? 'is-fav' : ''}`, { 'aria-pressed': String(favs.has(slug)) }) : null)),
    all ? bestList(slug) : null,
    buildTable(slug, mine),
    now ? h('section', { class: 'in-draft' }, h('h3', {}, 'In this draft'), h('p', { class: 'score' }, pts(now.total)), reasonList(now.reasons), h('div', { class: 'acts' }, button(`Pick ${pretty(slug)}`, () => { $('sheet').close(); take(slug); }, 'solid'), button('Why this score', () => scoreSheet(now, null, again), 'quiet'), top ? button(`Compare with ${top.name}`, () => compareSheet(now, top, again), 'quiet') : null)) : null,
    all ? h('section', {}, h('h3', {}, 'Best maps'), h('ul', { class: 'best-maps' }, bestMaps(slug, rank || null).map((m) => h('li', {}, button([mapPicture(m.map), h('span', {}, pretty(m.map))], () => mapSheet(m.map, again), 'map'))))) : null,
    group('Beats', duels(1)), group('Loses to', duels(-1)),
    stats.counters?.since && all ? h('p', { class: 'gist dates' }, `From Ranked games since ${shortDay(`${stats.counters.since}T12:00`)}. Team-mates can include trophy games.`) : null,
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
    !history.length ? h('p', {}, 'Finished drafts show up here. Mark each one won or lost, or connect your account and it happens by itself.') : null,
    r.all.played ? h('dl', { class: 'record' }, line('Overall', r.all), line('When your draft looked better', r.ahead), line('When theirs looked better', r.behind)) : null,
    lastGone ? h('p', { class: 'skipped' }, h('span', {}, `Deleted your ${pretty(lastGone.map)} draft.`), button('Undo', bringBack, 'quiet')) : null,
    r.all.played ? h('div', { class: 'roles', role: 'group', 'aria-label': 'Show drafts' }, [['all', 'All'], ['won', 'Won'], ['lost', 'Lost']].map(([k, label]) => button(label, () => { historyShow = k; historySheet(); }, 'role', { 'aria-pressed': String(historyShow === k) }))) : null,
    h('ul', { class: 'past' }, shown.map((x) => h('li', {},
      h('div', { class: 'past-head' }, h('strong', {}, pretty(x.map)), h('span', { class: 'gist' }, `${new Date(x.at).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}${x.auto ? ', result from your battle log' : ''}`), h('span', { class: 'score' }, pts(x.edge))),
      teamsRow(x),
      h('div', { class: 'past-acts' }, resultButtons(x, setting), openable(x) ? button('Open', () => reopen(x), 'quiet') : x.me && x.result ? button('Review', () => gameSheet({ won: 0, lost: 0, ...x }, historySheet), 'quiet') : null, button('Delete', () => forget(x), 'quiet', { 'aria-label': `Delete your draft on ${pretty(x.map)}` }))))),
    h('div', { class: 'acts' }, r.all.played ? button('Your stats', statsSheet, 'quiet') : null,
    history.length ? button('Delete all drafts', async () => { if (await ask('Delete all drafts?', `This deletes ${history.length === 1 ? 'your saved draft and its result' : `all ${history.length} saved drafts and their results`}. It can't be undone.`, 'Delete')) { store.set('history-since', Date.now()); lastGone = null; takeDown(history); saveHistory([]); historySheet(); render(); } }, 'quiet') : null));
}
function statsSheet() {
  const b = breakdown(history);
  const list = (title, rows, pic, none) => h('section', {}, h('h3', {}, title), rows.length ? h('ul', { class: 'tally' }, rows.slice(0, 8).map((x) => h('li', {}, pic(x.slug), h('strong', {}, pretty(x.slug)), h('span', { class: 'score' }, `won ${x.won} of ${x.played}`)))) : h('p', { class: 'gist' }, none));
  sheetFrom(historySheet, 'Your stats',
    list('Maps', b.maps, (m) => mapPicture(m, 'small'), ''),
    list('Playing as', b.you, (x) => face(x, { size: 40 }), 'Connect your account to fill this in.'),
    list('Tough opponents', b.tough, (x) => face(x, { size: 40 }), 'Nobody yet.'));
}
const teamsRow = (x) => h('span', { class: 'past-teams' }, h('span', { class: 'pair-of ours' }, x.allies.map((b) => { const f = face(b, { size: 36, label: true, lazy: true }); if (b === x.me) f.classList.add('played'); return f; })), h('span', {}, 'vs'), h('span', { class: 'pair-of theirs' }, x.enemies.map((b) => face(b, { size: 36, label: true, lazy: true }))));
const resultButtons = (x, act) => h('div', { class: 'result', role: 'group', 'aria-label': `Result on ${pretty(x.map)}` },
  button('Won', () => act(x.id, 'won'), `quiet ${x.result === 'won' ? 'won' : ''}`, { 'aria-pressed': String(x.result === 'won') }),
  button('Lost', () => act(x.id, 'lost'), `quiet ${x.result === 'lost' ? 'lost' : ''}`, { 'aria-pressed': String(x.result === 'lost') }));

// ---------- pieces ----------
function mapScreen() {
  const choose = (m) => (practising ? startPractice(m) : change((d) => { d.map = m; d.phase = 'bans'; }));
  const recent = [...new Set(history.map((x) => x.map))].filter((m) => stats.maps[m]).slice(0, 4);
  const today = form(history);
  const played = Object.fromEntries(breakdown(history).maps.map((x) => [x.slug, x]));
  const list = [['maps', 'Maps'], account ? ['games', `${whose('Your')} games`] : null, ['feed', "Everyone's drafts"], ['tiers', 'Tier list']].filter(Boolean);
  const tab = !practising && list.some(([k]) => k === homeTab) ? homeTab : 'maps';
  const tabs = h('div', { class: 'tabs', role: 'group', 'aria-label': 'Show' }, list.map(([k, text]) => button(text, () => { homeTab = k; render(); scrollTo(0, 0); app.querySelector('.tabs [aria-pressed="true"]')?.focus({ preventScroll: true }); }, '', { 'aria-pressed': String(tab === k) })));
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
    practising ? null : tabs,
    tab !== 'maps' ? null : h('div', { class: 'maps-head' }, h('h2', {}, practising ? 'Practice on which map?' : 'Which map is it?'),
      h('div', { class: 'maps-tools' }, practising
        ? [button('Random map', () => startPractice(), 'solid'), button('Cancel', () => { practising = false; render(); }, 'quiet')]
        : [find, past.length ? button('Last draft', undo, 'quiet') : null, button('Practice', () => { practising = true; render(); }, 'quiet')])),
    tab === 'maps' && today.won + today.lost ? h('p', { class: 'today' }, `Today: ${today.won} won, ${today.lost} lost${today.run >= 3 ? `, ${today.run} ${today.last === 'won' ? 'wins' : 'losses'} in a row` : ''}`) : null,
    practising ? h('div', { class: 'lead' }, h('p', {}, isTeam() ? 'Bots play the other team.' : 'Bots make the other five picks.'),
      friends.length ? null : button("Practice with a friend's account", () => friendSheet(), 'quiet')) : null,
    tab === 'maps' && recent.length ? h('div', { class: 'recent' }, h('h3', {}, 'Played lately'), recent.map((m) => button([mapPicture(m, 'small'), h('span', {}, pretty(m))], () => choose(m), 'quiet'))) : null,
    ...(tab === 'games' ? [gamesPanel()] : tab === 'feed' ? [feedPreview()] : tab === 'tiers' ? [tierPreview()] : [none, modes, h('p', { class: 'fresh' }, freshness(stats))]));
}

// Who plays your team's first, second or third pick, if that's known: "You" or a friend's name.
function playedBy(k) {
  if (!isTeam()) return draft.seat !== null && seats(draft.side)[k] === draft.seat ? 'You' : null;
  const id = byAt(draft, k); return id ? nameFor(id) : null;
}
// Everyone who could still take this pick, in order, then nobody in particular.
const freeFor = (k) => [...crewIds(), ...(crewIds().length < CREW ? ['other'] : [])].filter((id) => ![0, 1, 2].some((i) => i !== k && byAt(draft, i) === id));
function nextBy(k) { const l = [null, ...freeFor(k)]; return l[(l.indexOf(byAt(draft, k)) + 1) % l.length]; }
function whoBar() {
  const k = draft.allies.length, now = byAt(draft, k);
  return h('div', { class: 'whos', role: 'group', 'aria-label': "Who's picking?" }, h('span', { 'aria-hidden': 'true' }, 'Pick for'),
    [null, ...freeFor(k)].map((id) => button(id ? nameFor(id) : 'Anyone', () => { setBy(draft, k, id); showMore = false; store.set('draft', draft); render(); }, 'role', { 'aria-pressed': String(now === id) })));
}
function board() {
  const t = turn(draft), banning = draft.phase === 'bans';
  const mood = banning || t.done ? 'neutral' : t.mine ? 'mine' : 'theirs';
  const n = draft.allies.length + draft.enemies.length;
  const solo = draft.seat !== null && !isTeam();
  const title = banning ? (!draft.practice ? `Bans, ${draft.bans.length} of ${MAX_BANS}` : maxBans() === 1 ? 'Your ban' : `Your bans, ${draft.bans.length} of ${maxBans()}`) : fixing ? `Swap out ${pretty(draft[fixing.team][fixing.i])}` : t.done ? 'Draft finished'
    : botTurn() ? (t.mine ? 'Team-mate is picking' : "They're picking")
    : !t.mine ? (t.streak === 2 ? 'They pick two' : 'They pick')
    : isTeam() && byAt(draft, draft.allies.length) ? (byAt(draft, draft.allies.length) === 'me' ? 'Your pick' : `${nameFor(byAt(draft, draft.allies.length))} picks`)
    : !solo ? (t.streak === 2 ? 'Your team picks two' : 'Your team picks')
    : mineNow() ? 'Your pick' : draft.seat === n + 1 && t.streak === 2 ? 'Team-mate picks, then you' : 'Team-mate picks';
  const slot = (who, i) => {
    const mine = (who === 'F') === (draft.side === 'first');
    const team = mine ? 'allies' : 'enemies', at = ORDER.slice(0, i).filter((x) => x === who).length;
    const slug = draft[team][at], now = !banning && i === n, name = mine ? playedBy(at) : null, seat = name === 'You';
    const swap = fixing?.team === team && fixing.i === at;
    const filled = slug ? [face(slug, { size: 96 }), h('b', { class: 'order', 'aria-hidden': 'true' }, name ?? String(i + 1)), h('span', { class: 'name' }, pretty(slug))] : null, whoSays = name === 'You' ? 'you' : name ?? (mine ? 'your team' : 'their team');
    const inside = slug && !draft.practice ? button(filled, () => { fixing = swap ? null : { team, i: at }; render(); }, '', { 'aria-label': `Pick ${i + 1}, ${whoSays}: ${pretty(slug)}. Swap it`, 'aria-pressed': String(swap), title: 'Entered wrong? Swap it' })
      : slug ? h('span', { class: 'still' }, h('span', { class: 'sr' }, `Pick ${i + 1}, ${whoSays}: `), filled)
      : mine && !banning && isTeam() ? button([String(i + 1), name ? h('small', {}, name) : null], () => { setBy(draft, at, nextBy(at)); store.set('draft', draft); render(); }, '', { 'aria-label': `Pick ${i + 1}: ${name ?? 'anyone'}. Change who picks`, title: 'Tap to change who picks' })
      : mine && !banning && !draft.practice ? button(seat ? 'You' : String(i + 1), () => { draft.seat = seat ? null : i; showMore = false; store.set('draft', draft); render(); }, '', { 'aria-label': seat ? `Pick ${i + 1} is yours. Unset it` : `Make pick ${i + 1} yours`, title: seat ? 'This is your pick' : 'Tap if this pick is yours' })
      : [h('span', { class: 'sr' }, `Pick ${i + 1}, ${whoSays}`), h('span', { 'aria-hidden': 'true' }, seat ? 'You' : String(i + 1))];
    return h('li', { class: `slot ${mine ? 'us' : 'them'}${slug ? ' full' : ''}${now ? ' now' : ''}${seat ? ' seat' : ''}${swap ? ' swap' : ''}`, 'aria-current': now ? 'step' : null }, inside);
  };
  const team = (mine) => h('div', { class: `team ${mine ? 'us' : 'them'}` }, h('h3', {}, mine ? 'Your team' : 'Their team'),
    h('ol', { class: 'slots' }, ORDER.map((who, i) => (((who === 'F') === (draft.side === 'first')) === mine ? slot(who, i) : null))));
  const swapTeams = () => {
    change((d) => Object.assign(d, swapSides(d), { by: [] }));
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
      h('div', { class: 'mid-row' }, h('div', { class: 'tools' },
        past.length ? button('Undo', undo, `ghost ${t.done && !banning ? '' : 'docked'}`) : null,
        future.length ? button('Redo', redo, 'ghost') : null,
        button('New draft', () => newDraft(), 'ghost wide'),
        more([!banning && !draft.practice ? ['Swap teams', swapTeams] : null, n && !draft.practice ? ['Share', share] : null, ['Map info', () => mapSheet(draft.map)], ['New draft', () => newDraft(), 'narrow']].filter(Boolean), 'ghost')),
      !banning && draft.bans.length ? h('p', { class: 'banned' }, h('span', {}, 'Banned'), draft.bans.map((b) => face(b, { size: 32, label: true }))) : null)),
      banning ? banTray() : [team(true), team(false)]));
}

function meter() {
  const e = project(engineState());
  return h('p', { class: 'meter' }, h('strong', {}, `${Math.abs(e) < CLEAR ? 'About even' : e > 0 ? "You're ahead" : "They're ahead"} (${pts(e)})`), help('meter'));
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
    isTeam() ? h('p', { class: 'crew-line' }, h('span', {}, `Team: ${listNames(crewIds().map(nameFor))}`), button('Change', crewSheet, 'quiet')) : h('fieldset', { class: 'seats' }, h('legend', {}, 'Your pick', help('seat')), seats(draft.side).map((i) => choice('seat', i, draft.seat === i, String(i + 1), () => { draft.seat = i; if (draft.practice) draft.bans = draft.bans.slice(0, maxBans()); })), choice('seat', 'all', draft.seat === null, 'All', () => { draft.seat = null; })),
    button(draft.bans.length || draft.practice ? 'Start picks' : 'Start without bans', startPicks, 'go'));
}
function startPicks() {
  change((d) => {
    if (d.practice) d.bans.push(...botBans({ ...d, rank: rank || null }, MAX_BANS - Math.max(maxBans(d), d.bans.length)));
    else if (d.bans.length) { lastBans = [...d.bans]; store.set('last-bans', lastBans); }
    d.phase = 'picks';
  });
}
// Opens or closes the list of every brawler on a phone.
function show(on) {
  finding = on; app.classList.toggle('finding', on);
  if (on) $('find')?.focus({ preventScroll: true }); else $('dock-find').focus({ preventScroll: true });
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

const nameOfPlayer = (p) => (p.who === null ? 'You' : p === STRANGER ? 'Team-mate' : p.who);
const buildText = (b) => `${b.sp.name}, ${b.gadget.name}, ${listNames(b.gears.map((g) => g.name))} gears`;
// The star power, gadget and gears to use, and what's missing from the account it's for.
function buildLine(p) {
  const id = isTeam() ? p.me?.by : null, acc = isTeam() ? (id === 'me' ? account : friends.find((f) => f.account.tag === id)?.account) : isMine() ? account : null;
  const b = buildFor(p.slug, acc?.brawlers[p.slug]);
  return b ? h('p', { class: 'build' }, h('strong', {}, 'Build '), `${buildText(b)}. `, b.missing.length ? h('span', { class: 'lacks' }, `${(isTeam() ? p.me.who : friendName()) ?? 'You'} ${(isTeam() ? p.me.who : friendName()) ? "doesn't" : "don't"} have ${listNames(b.missing)}.`) : null) : null;
}
function pairText([a, b], by = null) {
  if (by) { const say = (p, x) => `${nameOfPlayer(p)} ${p.who === null ? 'take' : 'takes'} ${pretty(x)}`; return `${say(by[0], a)}, ${by[1].who === null ? 'you take ' + pretty(b) : say(by[1], b)}`; }
  const n = draft.allies.length + draft.enemies.length;
  if (draft.seat === n) return `You take ${pretty(a)}, team-mate takes ${pretty(b)}`;
  if (draft.seat === n + 1) return `Team-mate takes ${pretty(a)}, you take ${pretty(b)}`;
  return `${pretty(a)} and ${pretty(b)}`;
}
function suggestions(ranking) {
  const { picks, ranked, mine } = ranking, team = isTeam();
  let { pair } = ranking;
  if (team && pair) {
    const k = draft.allies.length, then = peopleFor(k + 1);
    if (crewIds().length < CREW && !draft.by?.includes('other')) then.push(STRANGER);
    pair = bestPair({ ...engineState(), skip: draft.skip }, peopleFor(k), then);
  }
  ideas = picks.map((p) => p.slug);
  if (!picks.length && draft.skip?.length) return h('section', { class: 'suggest' }, h('h2', {}, 'You skipped everyone who was left'), h('div', { class: 'acts' }, button('Show skipped again', unskip, 'solid')));
  if (!picks.length) return h('section', { class: 'suggest' }, h('h2', {}, `None of ${team ? "your team's" : whose()} brawlers are left`), h('p', {}, `See the best picks in general, or tick more brawlers under ${using ? 'their' : 'your'} account.`), h('div', { class: 'acts' }, button('See in general', () => setView('all'), 'solid')), team ? whoBar() : null);
  const [best, ...rest] = picks;
  const fav = mine && (isMine() || !hasMine()) ? ranked.find((p) => favs.has(p.slug)) : null, apart = fav && !picks.includes(fav) ? fav : null;
  const option = (p) => h('li', {},
    h('details', {},
      h('summary', {}, face(p.slug, { size: 48 }), h('span', { class: 'who' }, p.name, star(p.slug), team && ranked.some((x) => x.me?.by !== p.me?.by) ? h('small', {}, nameFor(p.me.by)) : null), h('span', { class: 'gist' }, p.reasons[0]), h('span', { class: 'score' }, pts(p.total)), whyTag()),
      reasonList(p.reasons), buildLine(p), matchupFaces(p.slug), h('div', { class: 'acts' }, button('Why this score', () => scoreSheet(p), 'quiet'), button(`Compare with ${best.name}`, () => compareSheet(best, p), 'quiet'), button('Skip', () => skip(p.slug), 'quiet'))),
    button(['Pick', keycap(p.slug)], () => take(p.slug), 'quiet', { 'aria-label': `Pick ${p.name}` }));
  const label = team ? (best.me.by === 'other' ? 'Best pick for your team-mate' : `Best pick for ${best.me.by === 'me' ? 'you' : best.me.who}`) : !mine ? 'Best pick for your team-mate' : !hasMine() ? 'Best pick' : isMine() ? `Best pick for ${friendName() ?? 'you'}` : 'Best pick in general';
  return h('section', { class: 'suggest' },
    team && turn(draft).mine ? whoBar() : null,
    h('article', { class: 'best' },
      h('div', { class: 'best-head' }, button(face(best.slug, { size: 96 }), () => brawlerSheet(best.slug), 'portrait', { 'aria-label': `More about ${best.name}` }), h('div', {}, h('h2', {}, best.name, star(best.slug)), h('p', { class: 'whose' }, label)), h('span', { class: 'score' }, h('span', { class: 'sr' }, 'Score '), pts(best.total))),
      reasonList(brief(best.reasons)),
      buildLine(best),
      h('div', { class: 'acts' }, button([`Pick ${best.name}`, keycap(best.slug)], () => take(best.slug), 'solid'), button('Why?', () => scoreSheet(best, ranked[1]), 'quiet'), button('Skip', () => skip(best.slug), 'quiet', { title: 'Leave it out of the suggestions for this draft' })),
      matchupFaces(best.slug)),
    draft.skip?.length ? h('p', { class: 'skipped' }, h('span', {}, `Skipping ${draft.skip.map(pretty).join(', ')}`), button('Show again', unskip, 'quiet')) : null,
    pair ? h('p', { class: 'pair' }, h('span', {}, 'Best two together', help('pair')), pair.picks.map((b) => face(b, { size: 32 })), h('strong', {}, pairText(pair.picks, pair.by))) : null,
    apart ? [h('h3', {}, `${whose('Your')} best favourite, ${place(ranked.indexOf(apart) + 1)} overall`), h('ul', { class: 'others' }, option(apart))] : null,
    rest.length ? h('h3', {}, 'Also good') : null,
    h('ul', { class: 'others' }, rest.map(option)),
    mine ? otherView(best) : null,
    ranked.length > 5 ? button(showMore ? 'Show fewer' : 'Show 10 more', () => { showMore = !showMore; render(); }, 'quiet more') : null);
}
// The three reasons that matter most, but never without the main warning.
function brief(reasons, count = 3) {
  const bad = reasons.find((r) => /^(Warning|Risk): /.test(r)), top = reasons.slice(0, count);
  return !bad || top.includes(bad) ? top : [...top.slice(0, -1), bad];
}

const skip = (slug) => change((d) => { d.skip = [...(d.skip ?? []), slug]; });
const unskip = () => change((d) => { d.skip = []; });
// What the other side of the switch would say, when it's someone else.
function otherView(best) {
  if (!hasMine() && !isTeam()) return null;
  const general = lensNow() !== 'all', top = rankAll({ ...engineState(general ? 'all' : 'me'), skip: draft.skip })[0];
  if (!top || top.slug === best.slug) return null;
  const missing = isMine() && owned.size && !owned.has(top.slug);
  return h('p', { class: 'other-view' }, face(top.slug, { size: 36 }),
    h('span', {}, general ? 'In general: ' : using ? `For ${friendName()}: ` : 'For you: ', h('strong', {}, top.name), ` (${pts(top.total)})`, missing ? `, not in ${whose()} brawlers` : ''),
    button(general ? 'See in general' : using ? `See ${friendName()}'s` : 'See mine', () => setView(general ? 'all' : 'me'), 'quiet'));
}
const keycap = (slug) => { const i = ideas.indexOf(slug); return !touch && i >= 0 && i < KEYS ? h('kbd', { 'aria-hidden': 'true' }, String(i + 1)) : null; };
const whyTag = () => h('span', { class: 'why-tag' }, 'Why?');
function banIdeas() {
  const list = suggestBans(engineState());
  const shield = protect(), kind = isTeam() ? "your team's best brawlers" : `${whose()} ${favs.size ? 'favourites' : 'best brawlers'}`;
  const bad = new Map((shield.size ? guard(engineState(), shield, 8) : []).map((x) => [x.slug, x]));
  const risky = [...bad.values()].filter((x) => !list.some((b) => b.slug === x.slug)).slice(0, 2);
  const full = draft.bans.length >= maxBans();
  ideas = list.map((b) => b.slug);
  const beaten = using || (hasMine() && !isMine()) ? [] : breakdown(history).tough.filter((x) => stats.overall[x.slug] && !draft.bans.includes(x.slug)).slice(0, 2);
  return h('section', { class: 'suggest' },
    !draft.bans.length && lastBans.length && !draft.practice ? h('p', { class: 'last-bans' }, button(['Same bans as last time', h('span', { class: 'faces' }, lastBans.map((b) => face(b, { size: 28, label: true })))], () => takeMany(lastBans), 'quiet')) : null,
    titled(h('h2', { class: 'plain' }, 'Who to ban'), 'bans'),
    h('ul', { class: 'others' }, list.map((b) => h('li', {},
      h('details', {}, h('summary', { class: 'no-score' }, face(b.slug, { size: 52 }), h('span', { class: 'who' }, b.name),
        h('span', { class: 'gist' }, `${b.str.top ? `Wins ${b.str.top.wr.toFixed(1)}% here` : 'Strong in this mode'}, banned ${b.str.ban.toFixed(0)}%`), whyTag()),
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
    titled(h('h2', { class: 'plain' }, 'They might pick'), 'theirs'),
    h('ul', {}, list.map((p) => h('li', {}, button([face(p.slug, { size: 56 }), h('span', {}, p.name)], () => take(p.slug), 'tile', { 'aria-label': `They picked ${p.name}` })))),
    button('Why these?', () => openSheet('Why these?', h('ul', { class: 'their-why' }, list.map((p) => h('li', {}, face(p.slug), h('div', {}, h('strong', {}, p.name), theirReasons(p).slice(0, 3).map((r) => h('p', {}, r))))))), 'quiet more'));
}

// tucked: on a phone it stays out of the way until you ask for it.
function picker(ranking = null, tucked = true) {
  const banning = draft.phase === 'bans', t = turn(draft);
  const gone = taken(), blind = draft.practice && !draft.hint && !banning && t.mine; // in practice you choose first, without help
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
    grid.replaceChildren(...list.map((b, i) => button([face(b, { size: 48, lazy: i > 30 }), star(b), h('span', {}, pretty(b)), scores?.has(b) ? h('span', { class: `tile-score ${scores.get(b) >= 1 ? 'good' : scores.get(b) <= -1 ? 'poor' : ''}` }, pts(scores.get(b))) : null], () => (looking ? brawlerSheet(b) : take(b)), `tile${q && !i ? ' first' : ''}`, { disabled: full && !looking, 'data-b': b })));
    const hit = findBrawler(q).slug;
    if (several(q)) {
      const { unknown } = findSeveral(q, free), fit = list.slice(0, room());
      note.textContent = `${fit.length ? `${touch ? 'Done' : 'Enter'} adds ${fit.map(pretty).join(', ')}` : ''}${unknown.length ? `${fit.length ? '. ' : ''}Not found or already taken: ${unknown.join(', ')}` : ''}`;
    } else note.textContent = list.length ? (looking ? 'Tap anyone to see their info' : touch || (full && !banning) ? '' : banning && !q && (full || draft.bans.length) ? 'Enter starts the picks' : full ? '' : q ? `Enter takes ${pretty(list[0])}` : ideas.length > 1 && !fixing ? `Keys 1 to ${Math.min(ideas.length, KEYS)} take the suggestions` : '') : hit && gone.has(hit) ? `${pretty(hit)} is already banned or picked` : `No brawler matches "${q}"`;
  };
  const input = h('input', { type: 'search', id: 'find', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', enterkeyhint: 'done', placeholder: fixing || full || (draft.practice && !banning) ? 'Type a name' : 'Type a name, or several with commas', readonly: full,
    on: { input: draw, keydown: (e) => { if (e.key !== 'Enter' || e.isComposing) return; e.preventDefault(); if (!input.value.trim() && banning && !e.repeat) { startPicks(); return; } const l = matches(input.value.trim()); if (several(input.value)) { if (l.length) takeMany(l); } else if (input.value.trim() && l.length) { if (looking) brawlerSheet(l[0]); else take(l[0]); } } } });
  const info = button('Info', () => { looking = !looking; info.setAttribute('aria-pressed', String(looking)); draw(); }, 'role info', { 'aria-pressed': String(looking), title: 'Look someone up without picking them' });
  const sort = scores ? button('Best first', () => { sortBest = !sortBest; store.set('sort', sortBest ? 'best' : 'name'); sort.setAttribute('aria-pressed', String(sortBest)); order(); draw(); }, 'role', { 'aria-pressed': String(sortBest), title: 'Sort by score instead of by name' }) : null;
  const roles = h('div', { class: 'roles', role: 'group', 'aria-label': 'Show one class' }, ROLES.map(([k, label]) => button(label, (e) => {
    role = role === k ? null : k;
    for (const b of roles.children) b.setAttribute('aria-pressed', 'false');
    e.currentTarget.setAttribute('aria-pressed', String(role === k));
    input.value = ''; draw();
  }, 'role', { 'aria-pressed': String(role === k), disabled: full })));
  draw();
  const label = fixing ? `Who was it instead of ${pretty(draft[fixing.team][fixing.i])}?` : full ? (!draft.practice ? 'All six bans are in' : maxBans() === 1 ? 'Your ban is in' : 'Your three bans are in') : banning ? 'Add a ban' : t.mine ? (blind ? 'Who would you pick?' : mineNow() ? 'Picked someone else?' : 'Who did they pick?') : 'Who did they pick?';
  return h('section', { class: `picker ${tucked ? 'tucked' : ''}` }, h('div', { class: 'picker-head' }, h('label', { for: 'find' }, label), h('div', { class: 'picker-tools' }, blind ? button('Show suggestions', () => { draft.hint = true; store.set('draft', draft); render(); }, 'role') : null, sort, info, tucked ? button('Close', () => show(false), 'role shut') : null)), fixing ? button('Keep it', () => { fixing = null; render(); }, 'quiet') : null, input, note, roles, grid);
}

const place = (n) => `${n}${[11, 12, 13].includes(n % 100) ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'}`;
function reviewPanel() {
  const list = review(engineState()), solo = list.filter((x) => x.mine), judged = solo.length ? solo : list;
  const near = judged.filter((x) => x.gap <= NEAR).length;
  const sum = solo.length ? { 'Best pick': 'You found the best pick', Great: 'Your pick was close to the best', Good: 'Your pick was good, with better around', Okay: 'Your pick was okay, with better around', Costly: 'Your pick cost your team a lot' }[solo[0].word]
    : near === 3 ? 'All three picks were close to the best' : `${near || 'None'} of your 3 picks ${near === 1 ? 'was' : 'were'} close to the best`;
  const shown = draft.practice ? [...solo, ...list.filter((x) => !x.mine)] : list; // in practice your own pick comes first
  return h('div', { class: 'review' }, titled(h('h3', {}, sum), 'review'), shown.map((x) => h('details', { open: x.mine && solo.length > 0 },
    h('summary', {}, face(x.slug, { size: 52 }), h('div', {},
      h('p', {}, h('strong', {}, playedBy(draft.allies.indexOf(x.slug)) ? `${playedBy(draft.allies.indexOf(x.slug))} (${pretty(x.slug)})` : pretty(x.slug)), ' ', h('span', { class: `mark ${x.gap <= NEAR ? 'good' : x.gap > 5 ? 'poor' : ''}` }, x.word)),
      h('p', { class: 'gist' }, x.place === 1 ? `Best of ${x.of} brawlers` : `${place(x.place)} best of ${x.of}, ${x.gap.toFixed(1)} behind ${pretty(x.best)}`)), whyTag()),
    pickReview(x))));
}
// One pick in full: what was good and bad about it, the best picks at that moment, and how it compares with the top one.
function pickReview(x, title = 'Best picks at that point') {
  const best = x.top[0], { good, bad } = explainChoice(x.pick, best, x.then.map, x.later);
  const points = (title, list, cls) => (list.length ? h('div', { class: cls }, h('h4', {}, title), h('ul', {}, list.map((t) => h('li', {}, t)))) : null);
  const row = (p, n) => h('li', { class: p.slug === x.slug ? 'picked' : '' }, h('details', {},
    h('summary', {}, h('span', { class: 'nth' }, String(n)), face(p.slug, { size: 40 }), h('span', { class: 'who' }, p.name, p.slug === x.slug ? h('small', {}, x.mine ? 'Your pick' : 'Picked') : null), h('span', { class: 'score' }, pts(p.total)), whyTag()),
    partList(explainPick(p, x.then))));
  return h('div', { class: 'pick-review' },
    h('div', { class: 'points' }, points('Good', good, 'pros'), points('Bad', bad, 'cons')),
    h('h4', {}, title),
    h('ol', { class: 'best-list' }, x.top.map((p, i) => row(p, i + 1)), x.top.some((p) => p.slug === x.slug) ? null : row(x.pick, x.place)),
    x.place > 1 ? [h('h4', {}, `${x.pick.name} against ${best.name}`), versusTable(x.pick, best, x.then)] : null);
}

// ---------- your last Ranked games ----------
const viewed = new Map(); // game -> how the pick fitted, until the account or rank changes
function playedGames() {
  if (!account) return [];
  const key = `${account.tag} ${account.at} ${rank} ${owned.size}`;
  if (viewed.key !== key) { viewed.clear(); viewed.key = key; }
  return matches(battles).filter((g) => g.result).reverse().slice(0, 30);
}
function viewOf(game) {
  if (!viewed.has(game.at)) viewed.set(game.at, hindsight(game, { owned: owned.size ? owned : null, me, rank: rank || null, who: friendName() }));
  return viewed.get(game.at);
}
const fitMark = (v) => h('span', { class: `mark ${['Great', 'Good'].includes(v.word) ? 'good' : v.word === 'Poor' ? 'poor' : ''}` }, `${v.word} pick`);
const scoreOf = (g) => `${g.result === 'won' ? 'Won' : 'Lost'}${g.won + g.lost > 1 ? ` ${g.won}–${g.lost}` : ''}`;
const gameRow = (g, back) => h('li', {}, button([h('strong', {}, pretty(g.map)), h('span', { class: `won-by ${g.result === 'won' ? 'us' : 'them'}` }, scoreOf(g)), h('span', { class: 'gist' }, ago(g.at)), fitMark(viewOf(g)), teamsRow(g)], () => gameSheet(g, back), 'feed-card game-card'));
function gamesPanel() {
  const list = playedGames(), all = list.map((game) => ({ game, view: viewOf(game) })), l = lessons(all), of = (c) => `${c.won} of ${c.played}`;
  if (!list.length) return h('p', { class: 'note' }, 'No Ranked games in the battle log yet.');
  return h('section', { class: 'games' },
    list.length < 4 ? null : h('div', { class: 'sum-up' },
      h('dl', { class: 'record' }, l.fit.played ? h('div', {}, h('dt', {}, 'Won with a good pick'), h('dd', {}, of(l.fit))) : null, l.rest.played ? h('div', {}, h('dt', {}, 'Won with a worse pick'), h('dd', {}, of(l.rest))) : null),
      l.often.length ? h('div', { class: 'often' }, h('p', {}, 'Often a better choice'), h('ul', {}, l.often.map((x) => h('li', {}, button([face(x.slug, { size: 36 }), h('span', {}, pretty(x.slug), h('small', {}, `${x.times} games`))], () => brawlerSheet(x.slug), ''))))) : null),
    h('ul', { class: 'feed' }, list.map((g) => gameRow(g, null))));
}
function gameSheet(g, back = null) {
  const v = viewOf(g), c = compare({ map: g.map, allies: g.allies, enemies: g.enemies, bans: [], rank: rank || null });
  sheetFrom(back, `${pretty(g.map)}, ${scoreOf(g).toLowerCase()}`,
    teamsRow(g),
    h('p', { class: 'lead-line' }, `${Math.abs(c.edge) < CLEAR ? 'The drafts were about even' : c.edge > 0 ? 'Your team had the better draft' : 'They had the better draft'} (${pts(c.edge)}).`),
    h('div', { class: 'review' }, h('h3', {}, `${friendName() ?? 'You'} played ${pretty(g.me)}: ${v.place === 1 ? 'best' : `${place(v.place)} best`} of ${v.of}`),
      pickReview(v, 'Best into that exact game'),
      h('p', { class: 'gist' }, "The battle log doesn't show bans, so some of these may have been banned.")));
}

// Who each of yours should look for and stay away from, from the same numbers as the table below it.
function gamePlan() {
  const rows = draft.allies.map((a, i) => {
    const vs = draft.enemies.map((e) => ({ e, d: versus(a, e, draft.map).d })).sort((x, y) => y.d - x.d);
    const go = vs[0].d > 1 ? vs[0].e : null, avoid = vs[2].d < -1 ? vs[2].e : null;
    const text = [go && `go for ${pretty(go)}`, avoid && `stay away from ${pretty(avoid)}`].filter(Boolean).join(', ') || 'even matchups';
    return h('li', {}, face(a), h('span', {}, h('strong', {}, playedBy(i) ? `${playedBy(i)} (${pretty(a)})` : pretty(a)), `: ${text}`));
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
      h('p', { class: 'gist' }, saved.auto ? 'From your battle log.' : forFriend() && !history.includes(saved) ? `Not in your history, because it's for ${friendName()}. Mark a result to add it.` : account && !using && !saved.result ? 'This fills in by itself after the match.' : ''),
      draft.shared || !history.includes(saved) ? null : h('p', { class: 'shared-note' }, h('span', {}, saved.pub ? "It's in everyone's drafts, without your name." : 'Only you can see this draft.'), button(saved.pub ? 'Take it down' : 'Show it to everyone', () => shareOne(saved, !saved.pub), 'quiet'))),
    reviewPanel()),
    h('div', { class: 'finish-side' },
    gamePlan(),
    titled(h('h3', { id: 'vs-title', class: 'vs-title' }, 'Matchups'), 'duels'),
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
  const typing = document.activeElement?.id === 'find';
  app.classList.toggle('finding', finding);
  {
    const t = turn(draft), live = draft.phase !== 'map' && !(draft.phase === 'picks' && t.done);
    const edge = live || draft.phase === 'map' ? 0 : compare(engineState()).edge;
    // Which way the board leans: to whoever is picking, and at the end to whoever drafted better.
    app.dataset.turn = draft.phase !== 'picks' ? 'none' : live ? (t.mine ? 'mine' : 'theirs') : Math.abs(edge) < CLEAR ? 'even' : edge > 0 ? 'ahead' : 'behind';
    document.body.dataset.phase = draft.phase === 'map' ? 'map' : live ? 'live' : 'done';
    drawLens();
    $('dock').hidden = !live || botTurn() || !!fixing; $('dock-undo').disabled = !past.length;
  }
  if (draft.phase === 'map') { app.replaceChildren(mapScreen()); return; }
  const t = turn(draft);
  if (draft.phase === 'picks' && t.done) { app.replaceChildren(board(), h('div', { class: 'work single' }, fixing ? picker(null, false) : finish())); return; }
  const banning = draft.phase === 'bans';
  if (botTurn()) { app.replaceChildren(board(), h('div', { class: 'work single waiting' }, h('p', {}, t.mine ? 'Your team-mate is choosing.' : 'The other team is choosing.'))); return; }
  if (fixing) app.replaceChildren(board(), h('div', { class: 'work single' }, picker(null, false)));
  else {
    const ranking = !banning && t.mine ? suggest({ ...engineState(), skip: draft.skip }, showMore ? 15 : 5) : null;
    const blind = ranking && draft.practice && !draft.hint;
    const left = banning ? banIdeas() : blind ? null : ranking ? suggestions(ranking) : theirIdeas();
    app.replaceChildren(board(), h('div', { class: `work ${blind ? 'single' : ''} ${banning ? 'banning' : ''}` }, left, picker(blind ? null : ranking, !blind)));
  }
  if (!touch || (typing && finding)) $('find')?.focus({ preventScroll: true });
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
// A person with newer data: new Power 11 brawlers get ticked, ticks they removed stay off.
function updated(p, raw) {
  const next = { ...readAccount(raw), before: p.account.before }, had = new Set(playable(p.account));
  return { ...p, account: next, battles: mergeBattles(p.battles, readBattles(raw)).slice(0, 150), owned: p.owned.length ? [...new Set([...p.owned, ...playable(next).filter((b) => !had.has(b))])] : p.owned };
}
async function refreshFriends() {
  let changed = false;
  for (const id of crewIds()) {
    const f = friends.find((x) => x.account.tag === id);
    if (!f || id === using || Date.now() - f.account.at < 10 * 60e3) continue;
    const { raw } = await lookUp(id);
    if (!raw || id === using) continue;
    friends = friends.map((x) => (x.account.tag === id ? updated(x, raw) : x)); store.set('friends', friends); changed = true;
  }
  if (changed && isTeam() && !$('find')?.value && !document.querySelector('dialog[open]')) render();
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
const TAG_HELP = "No password needed. The tag goes to Supercell through RoyaleAPI's proxy and is saved only in this browser.";
function friendSheet() {
  leaving = roster.open; roster.close(); $('account').replaceChildren(); // two boxes for a tag would share one label
  const note = h('p', { class: 'account-note', role: 'status' });
  openSheet("Add a friend's account", tagForm('Add', note, addFriend), note, h('p', { id: 'tag-help', class: 'gist' }, `It's under their name on their in-game profile. ${TAG_HELP}`));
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
  if (e.target.value === 'all') setView('all'); else if (e.target.value === 'team') teamView(); else switchTo(e.target.value === 'me' ? null : e.target.value);
  if (keyboard && !document.querySelector('dialog[open]')) $('lens').querySelector(':checked').focus();
});
$('dock-undo').addEventListener('click', undo);
$('dock-tiers').addEventListener('click', () => tierSheet());
$('dock-find').addEventListener('click', () => { if ($('app').querySelector('.tucked')) show(true); else $('find')?.focus(); });
{
  const use = (t) => { if (t === 'auto') delete document.documentElement.dataset.theme; else document.documentElement.dataset.theme = t; };
  const saved = ['light', 'dark'].includes(store.get('theme', 'auto')) ? store.get('theme', 'auto') : 'auto';
  use(saved);
  $('theme-at').replaceWith(menu({ id: 'theme', label: 'Colours', value: saved, pick: (t) => { store.set('theme', t); use(t); },
    groups: [{ list: [['auto', 'Same as my device'], ['light', 'Light'], ['dark', 'Dark']].map(([value, text]) => ({ value, text, art: () => h('i', { class: `swatch swatch-${value}`, 'aria-hidden': 'true' }) })) }] }));
}
const SHORTCUTS = [['Any letter', 'Search for a brawler or map'], ['Enter', 'Take the first result, or start the picks once the bans are in'], [',', 'Put it between names to add several at once'], ['1 to 6', 'Take a suggestion'], ['0', 'Switch to in general and back'], ['Right-click', "See a brawler's info"], ['Ctrl or Cmd + Z', 'Undo'], ['Ctrl or Cmd + Shift + Z', 'Redo'], ['Esc', 'Close a window, or stop swapping a pick'], ['?', 'Show this list']];
const shortcuts = () => openSheet('Keyboard shortcuts', h('dl', { class: 'keys' }, SHORTCUTS.map(([k, what]) => h('div', {}, h('dt', {}, h('kbd', {}, k)), h('dd', {}, what)))));
$('home').addEventListener('click', (e) => { if (e.metaKey || e.ctrlKey || e.shiftKey) return; e.preventDefault(); goHome(); });
$('keys-open').hidden = touch;
$('keys-open').addEventListener('click', shortcuts);
addEventListener('hashchange', openShared);
// Back closes what's open, then goes to the map screen, and only then leaves the site.
const deep = () => !!document.querySelector('dialog[open]') || finding || !!fixing || practising || draft.phase !== 'map';
const keepBack = () => { if (deep() && !window.history.state?.deep) window.history.pushState({ deep: true }, ''); };
addEventListener('click', () => setTimeout(keepBack));
addEventListener('popstate', () => {
  if (window.history.state?.deep || location.hash) return;
  const open = [...document.querySelectorAll('dialog[open]')].at(-1);
  if (open) open.close(); else if (finding) show(false); else if (fixing) { fixing = null; render(); } else if (practising || draft.phase !== 'map') goHome(); else return;
  keepBack();
});
addEventListener('keydown', (e) => {
  const tierBox = $('sheet').open ? $('tier-find') : null;
  if (tierBox && /^[a-z]$/i.test(e.key) && !e.metaKey && !e.ctrlKey && !e.altKey && e.target !== tierBox) { tierBox.focus({ preventScroll: true }); return; }
  const box = $('find') ?? $('find-map'), plain = !e.metaKey && !e.ctrlKey && !e.altKey && !document.querySelector('dialog[open]') && !e.target.matches?.('textarea');
  if (plain && !box?.value && !e.repeat) {
    if (e.key === '?') { e.preventDefault(); shortcuts(); return; }
    if (e.key === '0' && (hasMine() || isTeam())) { e.preventDefault(); setView(lensNow() !== 'all' ? 'all' : lastView === 'team' && crewIds().length >= 2 ? 'team' : 'me'); return; }
  }
  // Typing goes to the search box wherever you are. A space still presses the button you're on.
  if (plain && /^[a-z]$/i.test(e.key) && box && !box.disabled && document.activeElement !== box) box.focus({ preventScroll: true });
  if (/^[1-6]$/.test(e.key) && !e.metaKey && !e.ctrlKey && !e.altKey && !e.repeat && !fixing && !document.querySelector('dialog[open]') && !$('find')?.value) {
    const pick = ideas[e.key - 1];
    if (pick) { e.preventDefault(); take(pick); }
    return;
  }
  if (e.key === 'Escape' && finding && !document.querySelector('dialog[open]')) { show(false); return; }
  if (e.key === 'Escape' && fixing && !document.querySelector('dialog[open]')) { fixing = null; render(); return; }
  const key = e.key.toLowerCase();
  if (!['z', 'y'].includes(key) || !(e.metaKey || e.ctrlKey) || document.querySelector('dialog[open]')) return;
  if (e.target.matches?.('input[type=search]') && e.target.value) return; // let it undo typing
  const again = key === 'y' || e.shiftKey;
  if ((again ? future : past).length) { e.preventDefault(); (again ? redo : undo)(); }
});
app.addEventListener('contextmenu', (e) => {
  const b = e.target.closest?.('[data-b]')?.dataset.b;
  if (b) { e.preventDefault(); brawlerSheet(b); }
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
    ? `Everyone at Power ${RANKED_POWER} is ticked. Add this season's free brawlers, and untick any ${using ? 'they' : 'you'} never play.`
    : 'Picks for you only use the ones you tick.';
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
