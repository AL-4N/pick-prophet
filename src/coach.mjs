// Everything built on top of the scoring: tier lists, pick reviews and the practice bots.
import { stats, mapInfo } from './data.mjs';
import { ORDER, strength, specialist, playRate, rankAll, scorePick, suggestBans, yours, seats, turn, compare, threatsTo, duo } from './engine.mjs';
import { RANKED_POWER } from './account.mjs';
import { pointsAt, banBonus } from './tierpoints.mjs';
import { matchup, realMatchup } from './matchups.mjs';

// ---------- tier lists ----------
// A mode or map is ranked by how brawlers do there, never by how they do elsewhere. The overall list is the average of other
// sites' Ranked tier lists (scripts/tierlists.mjs), with one change: when few people play a brawler, it's mostly mains winning with it,
// so being above average counts for less.
export const TIERS = [['S', 4.5], ['A', 3.5], ['B', 2.5], ['C', 1.5], ['D', -Infinity]];
// "where" is one map, a mode, or "all" for every Ranked map. Modes and "all" average their maps.
export const mapsIn = (where) => (mapInfo(where) ? [where] : Object.keys(stats.maps).filter((m) => where === 'all' || stats.maps[m].mode === where));
function typical(slug, maps, rank) { return maps.reduce((s, m) => s + strength(slug, m, rank).value, 0) / maps.length; }
function places(maps, rank) {
  const list = Object.keys(stats.overall).map((slug) => ({ slug, score: typical(slug, maps, rank) })).sort((a, b) => b.score - a.score);
  return list.map((x, i) => ({ ...x, value: pointsAt((i + 0.5) / list.length) }));
}
const MIDDLE = 3; // tier points of an average brawler
const played = (points, slug, rank) => (points > MIDDLE ? MIDDLE + (points - MIDDLE) * specialist(playRate((rank && stats.ranks[rank]?.[slug]) || stats.overall[slug])) : points);
const ranked = new Map();
export function tiers(where, rank = null) {
  const key = `${where} ${rank}`;
  if (!ranked.has(key)) {
    const maps = mapsIn(where), listed = rank ? stats.lists?.ranks?.[rank] : stats.lists?.points, bans = stats.modes[mapInfo(maps[0])?.mode];
    const list = places(maps, rank).map(({ slug, score, value }) => ({ slug, score, value: where === 'all' ? played(listed?.[slug] ?? value, slug, rank) : Math.min(5, value + banBonus(bans?.[slug]?.ban ?? 0)) }));
    ranked.set(key, list.sort((a, b) => b.value - a.value || b.score - a.score).map(({ slug, value }) => ({ slug, value })));
  }
  const list = ranked.get(key);
  return TIERS.map(([name, from], i) => ({ name, list: list.filter((x) => x.value >= from && (!i || x.value < TIERS[i - 1][1])) }));
}

// ---------- the best of everything for one brawler ----------
const bests = new Map();
export function bestOf(slug) {
  if (bests.has(slug)) return bests.get(slug);
  const others = Object.keys(stats.overall).filter((b) => b !== slug);
  const real = others.map((b) => ({ slug: b, d: realMatchup(slug, b)?.d })).filter((x) => x.d !== undefined);
  const duels = (sign) => { // published numbers first, estimates only if there are none
    const pick = (list) => list.filter((x) => sign * x.d > 0).sort((a, b) => sign * (b.d - a.d))[0];
    const found = pick(real);
    if (found) return { ...found, real: true };
    const guess = pick(others.map((b) => ({ slug: b, d: matchup(slug, b).d })));
    return guess ? { ...guess, real: false } : null;
  };
  const mate = others.map((b) => ({ slug: b, d: duo(slug, b) })).filter((x) => x.d > 0).sort((a, b) => b.d - a.d)[0] ?? null;
  const modes = [...new Set(Object.values(stats.maps).map((m) => m.mode))].map((mode) => ({ mode, value: typical(slug, mapsIn(mode), null) })).sort((a, b) => b.value - a.value);
  const out = { counter: duels(-1), prey: duels(1), mate, map: bestMaps(slug)[0].map, mode: modes[0].mode };
  bests.set(slug, out);
  return out;
}
export const bestMaps = (slug, rank = null, count = 4) => Object.keys(stats.maps)
  .map((map) => ({ map, value: strength(slug, map, rank).value })).sort((a, b) => b.value - a.value).slice(0, count);
// Small samples swing wildly, so a trio with 70 games has to win a lot more than one with 700.
export const bestTrios = (map, count = 3) => [...mapInfo(map).trios].sort((a, b) => sure(b) - sure(a)).slice(0, count);
const sure = (t) => (t.wr - 50) * t.games / (t.games + 300);

// ---------- pick review ----------
// Replays the draft and asks, at each of your team's picks, how far it was from the best one available then.
export const CLOSE = 1.5;
export function review(state) {
  const allies = [], enemies = [], out = [];
  ORDER.forEach((who, at) => {
    const ours = (who === 'F') === (state.side === 'first');
    const slug = (ours ? state.allies : state.enemies)[ours ? allies.length : enemies.length];
    if (!slug) return;
    if (ours) {
      // In a team of friends each pick has its own player.
      const then = { ...state, ...state.each?.(allies.length), allies: [...allies], enemies: [...enemies] }, mine = yours(then, at);
      // If none of your own brawlers were left, compare with everyone.
      const own = rankAll(then, mine), ranked = own.length ? own : rankAll({ ...then, owned: null }, mine);
      const pick = ranked.find((p) => p.slug === slug) ?? scorePick(slug, then, { mine }), { total } = pick;
      const better = ranked.filter((p) => p.slug !== slug && p.total > total + 1e-9);
      const gap = better.length ? better[0].total - total : 0;
      out.push({ at, slug, mine: state.seat === at, place: better.length + 1, best: better[0]?.slug ?? slug, gap, word: !better.length ? 'Best pick' : gap <= CLOSE ? 'Great' : gap <= 3 ? 'Good' : gap <= 5 ? 'Okay' : 'Costly',
        pick, then, top: ranked.slice(0, 5), of: ranked.length + (ranked.includes(pick) ? 0 : 1), later: [] });
    }
    else for (const x of out) x.later.push(slug); // what they answered with
    (ours ? allies : enemies).push(slug);
  });
  return out;
}

// ---------- games you already played ----------
// What else could you have played into exactly those teams? The battle log shows neither bans nor pick order, so this is hindsight,
// and it's rated by place: with all six brawlers known, someone always scores far higher.
export const FITS = [['Great', 0.1], ['Good', 0.3], ['Okay', 0.6], ['Poor', 1]];
export function hindsight(game, { owned = null, me = null, rank = null, who = null } = {}) {
  const allies = game.allies.filter((b) => b !== game.me);
  const then = { map: game.map, side: 'second', seat: null, bans: [], allies, enemies: game.enemies, rank, owned, me, who };
  const own = rankAll(then, true), ranked = own.length ? own : rankAll({ ...then, owned: null }, true);
  const pick = ranked.find((p) => p.slug === game.me) ?? scorePick(game.me, then, { mine: true });
  const better = ranked.filter((p) => p.slug !== game.me && p.total > pick.total + 1e-9), of = ranked.length + (ranked.includes(pick) ? 0 : 1);
  return { slug: game.me, mine: true, place: better.length + 1, of, best: better[0]?.slug ?? game.me, gap: better.length ? better[0].total - pick.total : 0,
    word: FITS.find(([, upTo]) => better.length / of <= upTo)[0], pick, then, top: ranked.slice(0, 5), later: [] };
}
// What a run of games has in common: how you did when your pick fitted, and who kept being a better choice.
export function lessons(list) {
  const count = (l) => ({ won: l.filter((x) => x.game.result === 'won').length, played: l.filter((x) => x.game.result).length });
  const fits = (x) => ['Great', 'Good'].includes(x.view.word), often = {};
  for (const x of list) for (const p of x.view.top.slice(0, 3)) if (p.slug !== x.game.me) often[p.slug] = (often[p.slug] ?? 0) + 1;
  return { fit: count(list.filter(fits)), rest: count(list.filter((x) => !fits(x))), often: Object.entries(often).filter(([, n]) => n >= 2 && n >= list.length / 4).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([slug, times]) => ({ slug, times })) };
}

// ---------- who's ahead so far ----------
// Half a draft can't be compared fairly, so finish it with both teams taking their best pick each time.
// In 1,600 simulated drafts its sign matched the final one 62% of the time after one pick, 79% after three, 94% after four.
export const TELLING = 3;
export function project(state) {
  const s = { ...state, allies: [...state.allies], enemies: [...state.enemies] };
  for (let t; !(t = turn(s)).done;) {
    const view = t.mine ? s : flip(s);
    const best = rankAll(view)[0] ?? rankAll({ ...view, owned: null })[0];
    (t.mine ? s.allies : s.enemies).push(best.slug);
  }
  return compare(s).edge;
}

// ---------- bans that protect your favourites ----------
export function guard(state, favs, count = 2) {
  const gone = new Set([...state.allies, ...state.enemies, ...state.bans]), all = new Map();
  for (const f of favs) {
    if (gone.has(f)) continue;
    for (const c of threatsTo(f, state)) {
      if (favs.has(c.slug)) continue; // you might want to play it yourself
      const x = all.get(c.slug) ?? { slug: c.slug, value: 0, beats: [] };
      x.value += c.w;
      if (c.d <= -1.5) x.beats.push({ slug: f, d: c.d });
      all.set(c.slug, x);
    }
  }
  return [...all.values()].filter((x) => x.beats.length).sort((a, b) => b.value - a.value).slice(0, count)
    .map((x) => ({ ...x, beats: x.beats.sort((a, b) => a.d - b.d) }));
}

// The best brawlers on the tier list that you can't bring to Ranked yet.
export const worthUpgrading = (account, rank = null, count = 5) => tiers('all', rank)
  .flatMap((t) => t.list.map((x) => ({ slug: x.slug, tier: t.name, power: account.brawlers[x.slug]?.power ?? 0 })))
  .filter((x) => x.power < RANKED_POWER).slice(0, count);

// ---------- practice bots ----------
// The draft as the other team sees it. They don't know your account.
export const flip = (s) => ({ ...s, side: s.side === 'first' ? 'second' : 'first', allies: s.enemies, enemies: s.allies, owned: null, me: null, seat: null, skip: null });
// For when the teams were entered the wrong way round. Your pick stays your team's first, second or third.
export function swapSides(d) {
  const side = d.side === 'first' ? 'second' : 'first', place = seats(d.side).indexOf(d.seat);
  return { ...d, side, allies: d.enemies, enemies: d.allies, seat: place < 0 ? null : seats(side)[place] };
}
function draw(list, heat, rand) {
  const w = list.map((x) => Math.exp((x.score - list[0].score) / heat));
  let r = rand() * w.reduce((a, b) => a + b, 0);
  return list[w.findIndex((x) => (r -= x) <= 0)] ?? list[0];
}
// Good but not perfect, and different every time.
export function botPick(state, rand = Math.random) {
  const list = rankAll({ ...state, owned: null, me: null }, false).slice(0, 8).map((p) => ({ slug: p.slug, score: p.total }));
  return draw(list, 1.2, rand).slug;
}
export function botBans(state, count, rand = Math.random) {
  const bans = [];
  while (bans.length < count) bans.push(draw(suggestBans({ ...state, bans: [...state.bans, ...bans] }, 8).map((b) => ({ slug: b.slug, score: b.value })), 1.5, rand).slug);
  return bans;
}
