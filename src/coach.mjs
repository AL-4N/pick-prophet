// Everything built on top of the scoring: tier lists, pick reviews and the practice bots.
import { stats } from './data.mjs';
import { ORDER, strength, rankAll, scorePick, suggestBans, yours } from './engine.mjs';

// ---------- tier lists ----------
export const TIERS = [['S', 3], ['A', 1.5], ['B', 0], ['C', -2], ['D', -Infinity]];
export function tiers(map, rank = null) {
  const list = Object.keys(stats.overall).map((slug) => ({ slug, value: strength(slug, map, rank).value })).sort((a, b) => b.value - a.value);
  return TIERS.map(([name, from], i) => ({ name, list: list.filter((x) => x.value >= from && (!i || x.value < TIERS[i - 1][1])) }));
}
export const bestMaps = (slug, rank = null, count = 4) => Object.keys(stats.maps)
  .map((map) => ({ map, value: strength(slug, map, rank).value })).sort((a, b) => b.value - a.value).slice(0, count);
// Small samples swing wildly, so a trio with 70 games has to win a lot more than one with 700.
export const bestTrios = (map, count = 3) => [...stats.maps[map].trios].sort((a, b) => sure(b) - sure(a)).slice(0, count);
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
      const then = { ...state, allies: [...allies], enemies: [...enemies] }, mine = yours(then, at);
      // If none of your own brawlers were left, compare with everyone.
      const own = rankAll(then, mine), ranked = own.length ? own : rankAll({ ...then, owned: null }, mine);
      const total = (ranked.find((p) => p.slug === slug) ?? scorePick(slug, then, { mine })).total;
      const better = ranked.filter((p) => p.slug !== slug && p.total > total + 1e-9);
      const gap = better.length ? better[0].total - total : 0;
      out.push({ at, slug, mine: state.seat === at, place: better.length + 1, best: better[0]?.slug ?? slug, gap, word: !better.length ? 'Best pick' : gap <= CLOSE ? 'Great' : gap <= 3 ? 'Good' : gap <= 5 ? 'Okay' : 'Costly' });
    }
    (ours ? allies : enemies).push(slug);
  });
  return out;
}

// ---------- practice bots ----------
// The draft as the other team sees it. They don't know your account.
export const flip = (s) => ({ ...s, side: s.side === 'first' ? 'second' : 'first', allies: s.enemies, enemies: s.allies, owned: null, me: null, seat: null });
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
export function botBans(state, count = 3, rand = Math.random) {
  const bans = [];
  while (bans.length < count) bans.push(draw(suggestBans({ ...state, bans: [...state.bans, ...bans] }, 8).map((b) => ({ slug: b.slug, score: b.value })), 1.5, rand).slug);
  return bans;
}
