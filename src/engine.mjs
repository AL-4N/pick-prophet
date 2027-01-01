// Scores every available brawler for the current draft. Every term is in rough win-rate points,
// and the reasons are written from those same terms, so the explanation can't disagree with the pick.
import { stats, traits, mapTraits, brawlers, pretty, mapInfo } from './data.mjs';
import { matchup, REASON } from './matchups.mjs';

const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
const shrink = (value, prior, n, k) => (value * n + prior * k) / (n + k);

// F = team with first pick, S = the other team.
export const ORDER = ['F', 'S', 'S', 'F', 'F', 'S'];

export function turn(state) {
  const me = state.side === 'first' ? 'F' : 'S';
  const n = state.allies.length + state.enemies.length;
  if (n >= 6) return { done: true, mine: false, streak: 0, enemyLeft: 0 };
  const who = ORDER[n];
  let streak = 0;
  for (let i = n; i < 6 && ORDER[i] === who; i++) streak++;
  return { done: false, mine: who === me, streak, enemyLeft: ORDER.slice(n).filter((x) => x !== me).length };
}

// ---------- 1. How strong is this brawler here? ----------
const centre = new Map();
function edge(list, slug) {
  if (!centre.has(list)) {
    let w = 0, s = 0;
    for (const b of Object.values(list)) { w += b.games; s += b.games * b.wr; }
    centre.set(list, w ? s / w : 50);
  }
  return list[slug] ? list[slug].wr - centre.get(list) : null;
}

const modeMeans = {};
function mapShape(slug) {
  const mode = mapInfo(slug).mode;
  if (!modeMeans[mode]) {
    const now = Object.keys(stats.maps).filter((m) => stats.maps[m].mode === mode), same = (now.length ? now : [slug]).map((m) => mapTraits[m]);
    modeMeans[mode] = Object.fromEntries(['open', 'wall', 'bush'].map((k) => [k, same.reduce((s, m) => s + m[k], 0) / same.length]));
  }
  const m = mapTraits[slug], avg = modeMeans[mode];
  return { open: m.open - avg.open, wall: m.wall - avg.wall, bush: m.bush - avg.bush };
}
// Halved: against real map win rates these ratings point the right way but only weakly (scripts/check-maps.mjs).
export function mapFit(slug, map) {
  const t = traits[slug], m = mapShape(map);
  return 0.5 * clamp(0.25 * m.open * (t.range - 3) + 0.2 * m.wall * (t.lob - 1) + 0.2 * m.bush * (2.5 - t.range + t.vision), -1.5, 1.5);
}

// Few people play a brawler => mostly its mains do => its win rate flatters it. Counted over the drafts it isn't banned in, so a
// brawler everyone bans doesn't look unpopular.
export const playRate = (x) => (x ? x.pick / Math.max(0.1, 1 - x.ban / 100) : 0);
export const specialist = (pickPct) => clamp(1 + 0.18 * Math.log2(Math.max(pickPct, 0.05) / 2), 0.45, 1);

const cache = new Map();
export function strength(slug, map, rank) {
  const key = `${slug}|${map}|${rank ?? ''}`;
  if (cache.has(key)) return cache.get(key);
  const info = mapInfo(map);
  const all = stats.overall[slug];
  let out;
  if (!all) out = { value: -1.5, known: false };
  else {
    const mode = stats.modes[info.mode] ?? {};
    const modePick = Math.max(playRate(mode[slug]), 0.02);
    // How it does in this mode only. A brawler few people pick here starts out below average, whatever it wins elsewhere.
    const start = clamp(1.3 * Math.log2(Math.max(modePick, 0.02)), -5, 0);
    let e = stats.here?.modes?.[info.mode]?.[slug] ?? (mode[slug] ? shrink(edge(mode, slug), start, mode[slug].games, 1500) : start);
    const modeEdge = e;
    const top = info.top[slug];
    const here = stats.here?.maps[map]?.[slug] ?? null; // measured: how it does on this map against others of the mode
    if (top) e = shrink(top.wr - 50, e + (here ?? 0), top.games, 1500);
    else {
      e += here ?? mapFit(slug, map);
      // The map page lists the top 10, so anyone well played but unlisted did worse than 10th.
      // Early in a season the list is short because most brawlers have too few games yet, which says nothing about them.
      const listed = Object.values(info.top);
      if (listed.length >= 8 && info.battles > 20000 && (mode[slug]?.games ?? 0) > 3000) e = Math.min(e, Math.min(...listed.map((x) => x.wr)) - 50);
    }
    let rankShift = 0;
    const list = rank && stats.ranks[rank];
    if (list?.[slug]) rankShift = 0.7 * shrink(edge(list, slug) - edge(stats.overall, slug), 0, list[slug].games, 2500);
    if (rank) rankShift += stats.rankModes?.[rank]?.[info.mode]?.[slug] ?? 0;
    e += rankShift;
    const trust = specialist(modePick);
    out = { value: e > 0 ? e * trust : e, raw: e, modeEdge, here, rankShift, trust, top, place: top ? Object.values(info.top).filter((x) => x.wr > top.wr).length + 1 : null, known: true, pick: modePick, ban: all.ban };
  }
  cache.set(key, out);
  return out;
}

// ---------- 2. Matchups, including this map's own quirks ----------
const quirks = new Map(); // map -> "a|b" -> that pair's own result on the map
function quirkOf(a, b, map) {
  let list = quirks.get(map);
  if (!list) {
    quirks.set(map, list = new Map());
    for (const x of mapInfo(map).duels) for (const [k, sign] of [[`${x.a}|${x.b}`, 1], [`${x.b}|${x.a}`, -1]]) if (!list.has(k)) list.set(k, clamp(sign * x.d * x.games / (x.games + 600), -4, 4));
  }
  return list.size ? list.get(`${a}|${b}`) : undefined;
}
// Range is worth more on open maps: true in 59 of 97 of the published per-map matchups, so only a nudge.
const gap = (base, a, b, map, quirk) => base.d + clamp(0.2 * (traits[a].range - traits[b].range) * (mapTraits[map].open - 3), -1.5, 1.5) + (quirk ?? 0);
export function versus(a, b, map) {
  const base = matchup(a, b), quirk = quirkOf(a, b, map), d = gap(base, a, b, map, quirk);
  return quirk === undefined ? { ...base, d } : { ...base, d, quirk };
}

// Three tanks on one team are partly the same problem, so each extra counter adds less.
// The published numbers also cover all modes and only the most extreme matchups, hence no weight above 0.8.
const OVERLAP = [0.8, 0.55, 0.35];
export function stack(values) {
  const side = (list) => list.sort((a, b) => Math.abs(b) - Math.abs(a)).reduce((s, d, i) => s + d * OVERLAP[Math.min(i, 2)], 0);
  return side(values.filter((d) => d > 0)) + side(values.filter((d) => d < 0));
}

// ---------- 3. Team-mates ----------
export function duo(a, b) {
  const seen = [stats.brawlers[a]?.mates[b], stats.brawlers[b]?.mates[a]].filter(Boolean);
  if (!seen.length) return 0;
  // Halved because many of these pairs are premade teams, not a kit combo.
  return 0.5 * seen.reduce((s, x) => s + x.d * x.games / (x.games + 800), 0) / seen.length;
}
function trioBonus(slug, allies, map, taken) {
  if (!allies.length) return { value: 0 };
  let best = { value: 0 };
  for (const t of mapInfo(map).trios) {
    if (!t.team.includes(slug) || !allies.every((x) => t.team.includes(x))) continue;
    if (t.team.some((x) => x !== slug && !allies.includes(x) && taken.has(x))) continue; // third member banned or picked
    const v = Math.min(2, 0.2 * (t.wr - 50) * t.games / (t.games + 300)) * (allies.length === 2 ? 1 : 0.6);
    if (v > best.value) best = { value: v, trio: t };
  }
  return best;
}

// ---------- 4. Does the team still make sense? ----------
export const need = (text) => text.replace(/^answer/, 'an answer'); // "gives your team an answer to their tanks"
export function holes(team, enemies, map) {
  const T = team.map((s) => traits[s]), M = mapTraits[map], mode = mapInfo(map).mode;
  const left = 3 - team.length, max = (k) => Math.max(0, ...T.map((t) => t[k]));
  const out = [];
  // Missing things can still be fixed by later picks, so they cost less early on.
  const missing = (id, cost, text) => out.push({ id, cost: cost * [1, 0.5, 0.2, 0][left], text });
  const clash = (id, cost, text) => out.push({ id, cost, text });
  const tanks = enemies.filter((e) => traits[e].tank >= 4).length;
  if (max('shred') <= 3) missing('shred', 1 + 1.2 * tanks, tanks ? 'answer to their tanks' : 'tank-killing damage');
  if (max('range') <= 3) missing('range', M.open >= 4 ? 2.5 : 1, 'long range');
  if (max('tank') <= 2 && max('cc') <= 2) missing('peel', 1.5, 'protection against divers');
  if (['brawl-ball', 'hot-zone'].includes(mode) && max('tank') <= 3 && max('area') <= 3) missing('hold', 1.5, 'someone to hold space');
  if (['double-swoosh', 'sneaky-fields', 'undermine', 'flaring-phoenix'].includes(map) && max('vision') === 0) missing('vision', 0.6, 'bush vision');
  const lobs = T.filter((t) => t.lob >= 5).length;
  if (lobs >= 2) clash('lobs', 1.5 * (lobs - 1) ** 1.5, `${lobs} throwers get rushed down`);
  const heals = T.filter((t) => t.heal >= 4).length;
  if (heals >= 2) clash('heals', 1.5, 'two healers leave too little damage');
  const melee = T.filter((t) => t.range <= 2).length;
  if (melee >= 3 || (melee >= 2 && M.open >= 4)) clash('melee', melee >= 3 ? 2 : 1.2, 'too many short-range brawlers');
  if (lobs && T.some((t) => t.brk >= 3 && t.lob < 5)) clash('walls', 0.6, "wall-breaking removes your thrower's cover");
  return out;
}

// ---------- 5. What could they still pick into it? ----------
// Everyone who beats this brawler here, worst first. The stats never change while the page is open, so each list is made once.
const lists = new Map(), odds = new Map();
// How likely each brawler is to be picked here at all.
function chances(map, rank) {
  const key = `${map}|${rank ?? ''}`;
  let list = odds.get(key);
  if (!list) odds.set(key, list = brawlers.map((c) => {
    const s = strength(c, map, rank);
    return [c, clamp(0.35 + s.value / 8 + Math.log2(Math.max(s.pick ?? 0.1, 0.1)) / 12, 0.05, 1)];
  }));
  return list;
}
function counters(slug, map, rank) {
  const key = `${slug}|${map}|${rank ?? ''}`, done = lists.get(key);
  if (done) return done;
  const threats = [];
  for (const [c, likely] of chances(map, rank)) {
    if (c === slug) continue;
    const d = gap(matchup(slug, c), slug, c, map, quirkOf(slug, c, map));
    if (d >= 0) continue;
    threats.push({ slug: c, d, w: -d * likely });
  }
  lists.set(key, threats.sort((a, b) => b.w - a.w));
  return threats;
}
// Works out one brawler's matchups ahead of time, so the first draft doesn't have to wait for all of them.
export const prepare = (slug) => { for (const c of brawlers) matchup(slug, c); };
export const threatsTo = (slug, state) => {
  const taken = new Set([...state.allies, ...state.enemies, ...state.bans]);
  return counters(slug, state.map, state.rank).filter((c) => !taken.has(c.slug));
};
export function risk(slug, state, enemyLeft, taken) {
  if (!enemyLeft) return { value: 0, threats: [] };
  const threats = [];
  for (const c of counters(slug, state.map, state.rank)) if (!taken.has(c.slug) && threats.push(c) === 3) break;
  const weights = [0.5, 0.3, 0.15].slice(0, enemyLeft);
  return { value: weights.reduce((s, w, i) => s + w * (threats[i]?.w ?? 0), 0), threats };
}

// Win rates come from games where, on average, half of the other team picked afterwards and could counter it. So they already hold
// about half of this risk, and only the other half counts for a pick. On games from after the stats were made, the top 5 first picks
// did better this way than with all of it (scripts/newgames.mjs).
export const RISK = 0.5;

// ---------- Whose pick is it? ----------
// In solo Ranked you control one of your team's three picks. state.seat is that pick's place in the order (0-5).
// Your account and brawler list only count for that pick. With no seat they count for the whole team.
export const yours = (state, at = state.allies.length + state.enemies.length) => state.seat == null || state.seat === at;
export const seats = (side) => ORDER.flatMap((x, i) => ((x === 'F') === (side === 'first') ? [i] : []));

// ---------- Put together ----------
export function scorePick(slug, state, { enemyLeft = turn(state).enemyLeft, mine = yours(state) } = {}) {
  const { map, allies, enemies, bans, rank } = state;
  const me = mine ? state.me?.[slug] : null;
  const taken = new Set([...allies, ...enemies, ...bans]);
  const str = strength(slug, map, rank);
  const vs = enemies.map((e) => ({ enemy: e, ...versus(slug, e, map) }));
  let counter = stack(vs.map((x) => x.d));
  // Matchup wins by a brawler almost nobody plays are mostly its mains winning.
  if (counter > 0 && str.known) counter *= 0.4 + 0.6 * str.trust;
  const pals = allies.map((a) => ({ ally: a, d: duo(slug, a) }));
  const trio = trioBonus(slug, allies, map, taken);
  const synergy = clamp(pals.reduce((s, x) => s + x.d, 0) + trio.value, -4, 4);
  const before = holes(allies, enemies, map), after = holes([...allies, slug], enemies, map);
  const late = [0.2, 0.5, 1][allies.length];
  const cost = (list) => list.reduce((s, h) => s + h.cost, 0);
  const fixed = allies.length ? before.filter((h) => !after.some((x) => x.id === h.id)) : [];
  const fixedValue = fixed.reduce((s, h) => s + h.cost / [0, 0.2, 0.5][allies.length] * late, 0);
  const added = after.filter((h) => !before.some((b) => b.id === h.id));
  const team = clamp(0.5 * fixedValue - cost(added), -5, 3);
  const full = risk(slug, state, enemyLeft, taken), danger = { ...full, value: RISK * full.value };
  const you = me?.value ?? 0;
  const total = str.value + counter + synergy + team - danger.value + you;
  const pick = { slug, name: pretty(slug), total, parts: { strength: str.value, counter, synergy, team, risk: -danger.value, you }, me, str, vs, pals, trio, fixed, added, danger };
  // Written only when someone reads them: most brawlers in a ranking are never shown.
  let words;
  Object.defineProperty(pick, 'reasons', { enumerable: true, get: () => (words ??= explain(pick, state)) });
  return pick;
}

export function available(state) {
  const taken = new Set([...state.allies, ...state.enemies, ...state.bans]);
  return brawlers.filter((b) => !taken.has(b) && stats.overall[b]);
}

// Everyone who can still be picked, best first. "mine" limits it to your brawlers and adds your account.
// state.skip holds brawlers you don't want suggested in this draft.
export const rankAll = (state, mine = yours(state)) => available(state).filter((b) => (!mine || !state.owned || state.owned.has(b)) && !state.skip?.includes(b))
  .map((b) => scorePick(b, state, { mine })).sort((a, b) => b.total - a.total);

export function suggest(state, count = 5) {
  const at = state.allies.length + state.enemies.length;
  const mine = yours(state, at), ranked = rankAll(state, mine);
  const t = turn(state);
  let pair = null;
  if (t.mine && t.streak === 2) {
    const nextMine = yours(state, at + 1);
    const first = ranked.slice(0, 14), next = (nextMine === mine ? ranked : rankAll(state, nextMine)).slice(0, 14);
    for (const a of first) for (const b of next) {
      if (a.slug === b.slug) continue;
      const second = scorePick(b.slug, { ...state, allies: [...state.allies, a.slug] }, { enemyLeft: t.enemyLeft, mine: nextMine });
      const total = a.total + second.total;
      if (!pair || total > pair.total + 1e-9) pair = { picks: [a.slug, b.slug], total };
    }
  }
  return { turn: t, picks: ranked.slice(0, count), pair, ranked, mine };
}

export function suggestBans(state, count = 6) {
  const pool = available(state);
  return pool.map((slug) => {
    const s = strength(slug, state.map, state.rank);
    const taken = new Set([...state.bans, slug]);
    const answer = risk(slug, state, 3, taken);
    // Hard to answer + strong here + the ladder already treats it as a problem.
    const parts = { strength: s.value, banned: 0.05 * Math.min(s.ban ?? 0, 50), answer: -0.6 * answer.value };
    return { slug, name: pretty(slug), value: parts.strength + parts.banned + parts.answer, parts, threats: answer.threats, str: s, answers: answer.threats.map((t) => pretty(t.slug)) };
  }).sort((a, b) => b.value - a.value).slice(0, count);
}

// Rough comparison of two finished drafts. Not a win probability.
export function compare(state) {
  const side = (us, them) => us.reduce((s, a) => s + strength(a, state.map, state.rank).value, 0)
    + us.flatMap((a, i) => us.slice(i + 1).map((b) => duo(a, b))).reduce((s, x) => s + x, 0)
    - holes(us, them, state.map).reduce((s, h) => s + h.cost, 0);
  const duels = 0.5 * state.allies.flatMap((a) => state.enemies.map((e) => versus(a, e, state.map).d)).reduce((s, x) => s + x, 0);
  return { edge: side(state.allies, state.enemies) - side(state.enemies, state.allies) + duels, duels };
}

// ---------- Reasons ----------
const pts = (x) => `${x >= 0 ? '+' : '−'}${Math.abs(x).toFixed(1)}`;
function explain(p, state) {
  const out = [];
  const M = mapInfo(state.map), mapName = pretty(state.map), modeName = pretty(M.mode);
  const add = (weight, text) => out.push({ weight, text });
  const s = p.str;
  if (s.top) add(Math.abs(s.value) + 0.5, `#${s.place} on ${mapName}: wins ${s.top.wr.toFixed(1)}% of ${s.top.games.toLocaleString('en-US')} ranked games there`);
  else if (s.known && s.value > 0.8 && s.modeEdge > 0.5) add(s.value, `Strong in ${modeName} right now (${pts(s.modeEdge)} vs average)`);
  else if (s.known && s.value < -1 && s.modeEdge < -0.5) add(-s.value, `Warning: weak in ${modeName} right now (${pts(s.modeEdge)} vs average)`);
  if (s.known && !s.top && Math.abs(s.here ?? 0) >= 1) add(Math.abs(s.here), s.here > 0 ? `Better on ${mapName} than on other ${modeName} maps (${pts(s.here)})` : `Warning: worse on ${mapName} than on other ${modeName} maps (${pts(s.here)})`);
  if (s.known && s.pick < 0.1) add(6, `Warning: almost nobody picks it in ${modeName} (${s.pick.toFixed(2)}% of picks), so this is a shaky call`);
  else if (s.known && s.raw > 1.5 && s.trust < 0.75 && !p.me?.practised) add(0.9, `Only ${s.pick.toFixed(1)}% of ${modeName} picks, so mostly mains play it. Skip it if you're not practised`);
  for (const n of p.me?.notes ?? []) add(n.weight, n.text);
  for (const v of p.vs) {
    const e = pretty(v.enemy);
    if (Math.abs(v.d) < 1) continue;
    const src = v.real ? `${v.games.toLocaleString('en-US')} games` : 'my estimate';
    const why = v.why && REASON[v.why] ? `. ${v.d > 0 ? REASON[v.why](p.name, e) : REASON[v.why](e, p.name)}` : '';
    add(Math.abs(v.d) + (v.real ? 0.5 : 0), v.d > 0 ? `Good into ${e} (${pts(v.d)}, ${src})${why}` : `Warning: bad into ${e} (${pts(v.d)}, ${src})${why}`);
  }
  if (p.trio.trio) add(p.trio.value + 0.3, `One of this map's best trios: ${p.trio.trio.team.map(pretty).join(', ')} (${p.trio.trio.games} games)`);
  for (const a of p.pals) if (a.d >= 0.6) add(a.d, `Pairs well with ${pretty(a.ally)} (${pts(a.d)})`);
  for (const h of p.fixed) add(h.cost + 0.1, `Gives your team ${need(h.text)}`);
  for (const h of p.added) if (h.cost >= 0.6) add(h.cost + 0.2, h.id === 'lobs' || h.id === 'heals' || h.id === 'melee' || h.id === 'walls' ? `Warning: ${h.text}` : `Warning: your team would have no ${h.text}`);
  if (p.danger.threats.length) {
    const t = p.danger.threats.slice(0, 2).map((x) => pretty(x.slug)).join(' or ');
    if (p.danger.value >= 1.5 * RISK) add(p.danger.value, `Risk: they can still answer with ${t}`);
    else add(0.4, `Hard to counter from what's left (watch for ${t})`);
  }
  if (!out.length) add(0, 'Nothing stands out either way, so it scores about average');
  return out.sort((a, b) => b.weight - a.weight).slice(0, p.me ? 5 : 4).map((x) => x.text);
}
