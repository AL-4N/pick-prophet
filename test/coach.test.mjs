import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stats, brawlers } from '../src/data.mjs';
import { ORDER, rankAll, turn, compare, versus, strength, specialist, playRate } from '../src/engine.mjs';
import { tiers, mapsIn, bestOf, bestMaps, bestTrios, review, flip, botPick, botBans, project, guard, swapSides, worthUpgrading } from '../src/coach.mjs';
import { matchup } from '../src/matchups.mjs';

const state = (o = {}) => ({ map: 'safe-zone', side: 'first', seat: null, bans: [], allies: [], enemies: [], rank: null, owned: null, me: null, ...o });
const seeded = (n) => () => ((n = (n * 1103515245 + 12345) % 2147483648) / 2147483648);

test('tier lists hold everyone once, in order, with a short S tier', () => {
  for (const map of Object.keys(stats.maps)) for (const rank of [null, 'masters']) {
    const t = tiers(map, rank), all = t.flatMap((x) => x.list);
    assert.equal(new Set(all.map((x) => x.slug)).size, Object.keys(stats.overall).length);
    assert.equal(all.length, Object.keys(stats.overall).length);
    assert.ok(all.every((x, i) => !i || all[i - 1].value >= x.value));
    assert.ok(t[0].list.length <= 14, `${map} has ${t[0].list.length} in S`);
  }
  assert.equal(bestMaps('bea').length, 4);
  for (const map of Object.keys(stats.maps)) assert.ok(bestTrios(map).every((t) => t.team.length === 3));
});
test('review calls the best pick the best and spots a bad one', () => {
  const s = state();
  const best = rankAll(s)[0].slug, worst = rankAll(s).at(-1).slug;
  assert.deepEqual([review(state({ allies: [best] }))[0].word, review(state({ allies: [best] }))[0].place], ['Best pick', 1]);
  const bad = review(state({ allies: [worst] }))[0];
  assert.equal(bad.word, 'Costly'); assert.equal(bad.best, best); assert.ok(bad.gap > 5);
});
test('review only uses what was known at the time', () => {
  const full = state({ side: 'second', seat: 2, enemies: ['colt', 'bo', 'emz'], allies: ['nori', 'bea', 'bibi'] });
  const r = review(full);
  assert.deepEqual(r.map((x) => [x.at, x.slug, x.mine]), [[1, 'nori', false], [2, 'bea', true], [5, 'bibi', false]]);
  const early = review({ ...full, enemies: ['colt'], allies: ['nori'] })[0];
  assert.deepEqual([early.gap, early.place], [r[0].gap, r[0].place]);
  // your own brawler list only limits your own pick
  const own = review({ ...full, owned: new Set(['bea', 'poco']) });
  assert.ok(own[1].place <= 2 && ['bea', 'poco'].includes(own[1].best));
  assert.equal(own[0].place, r[0].place);
  const none = review({ ...full, bans: ['poco'], owned: new Set(['poco']) })[1];
  assert.deepEqual([none.place, none.best], [r[1].place, r[1].best]);
});
test('practice bots finish legal, varied and decent drafts', () => {
  const seen = new Set(); let edge = 0;
  const maps = Object.keys(stats.maps);
  for (let n = 0; n < 24; n++) {
    const rand = seeded(n + 7), s = state({ map: maps[n], side: n % 2 ? 'first' : 'second', bans: ['edgar'] });
    s.bans.push(...botBans(s, 5, rand));
    while (!turn(s).done) { const mine = turn(s).mine; (mine ? s.allies : s.enemies).push(botPick(mine ? s : flip(s), rand)); }
    const all = [...s.bans, ...s.allies, ...s.enemies];
    assert.equal(new Set(all).size, 12); assert.ok(all.every((b) => brawlers.includes(b)));
    assert.ok(review(s).every((x) => x.gap < 7));
    seen.add(s.allies.join()); edge += Math.abs(compare(s).edge);
  }
  assert.ok(seen.size > 20); assert.ok(edge / 24 < 15, `average gap between bot teams ${edge / 24}`);
  const a = Array.from({ length: 30 }, (_, i) => botPick(state(), seeded(i * 99 + 1)));
  assert.ok(new Set(a).size >= 3, 'should not always open the same way');
  assert.deepEqual(flip(flip(state({ allies: ['bo'], enemies: ['emz'] }))).allies, ['bo']);
  assert.equal(ORDER.length, 6);
});
test('who is ahead: same as the final score at the end, mirrored for the other team, and a bad pick hurts', () => {
  const done = state({ allies: ['bo', 'emz', 'nori'], enemies: ['colt', 'ash', 'bea'] });
  assert.equal(project(done), compare(done).edge);
  for (const map of Object.keys(stats.maps)) {
    const s = state({ map, allies: ['bo'], enemies: ['colt', 'emz'] });
    assert.ok(Math.abs(project(s) + project(flip(s))) < 1e-9, map);
    const r = rankAll(state({ map }));
    assert.ok(project(state({ map, allies: [r[0].slug] })) > project(state({ map, allies: [r.at(-1).slug] })) + 3, map);
  }
  assert.ok(Number.isFinite(project(state({ owned: new Set(['bo']), bans: ['bo'] }))));
});
test('protective bans beat your favourites, and are never taken or favourites themselves', () => {
  const favs = new Set(['colt', 'bea', 'tick']);
  for (const map of Object.keys(stats.maps)) {
    const s = state({ map, bans: ['edgar', 'mortis'] }), list = guard(s, favs, 3);
    assert.equal(list.length, 3);
    for (const x of list) { assert.ok(!favs.has(x.slug) && !s.bans.includes(x.slug)); for (const b of x.beats) assert.ok(versus(b.slug, x.slug, map).d <= -1.5); }
  }
  assert.deepEqual(guard(state(), new Set()), []);
  assert.deepEqual(guard(state({ bans: ['colt'] }), new Set(['colt'])), []);
});
const placed = (where, slug, rank) => tiers(where, rank).flatMap((t) => t.list).find((x) => x.slug === slug).value;
test('the overall tier list follows the other sites, with less credit for brawlers few people play', () => {
  assert.deepEqual([mapsIn('all').length, mapsIn('heist').length, mapsIn('safe-zone')], [24, 4, ['safe-zone']]);
  for (const [slug, points] of Object.entries(stats.lists.points)) {
    const v = placed('all', slug), kept = specialist(playRate(stats.overall[slug]));
    assert.ok(Math.abs(v - (points > 3 ? 3 + (points - 3) * kept : points)) < 1e-9, slug);
    assert.equal(tiers('all').find((t) => t.list.some((x) => x.slug === slug)).name, v >= 4.5 ? 'S' : v >= 3.5 ? 'A' : v >= 2.5 ? 'B' : v >= 1.5 ? 'C' : 'D', slug);
  }
  assert.ok(Number.isFinite(placed('all', 'test-brawler')), 'someone no site lists still gets a place');
});
test('a mode is ranked by results in that mode, whatever a brawler does elsewhere', () => {
  // Chuck wins a lot of Heist and Hot Zone, but only 44% of Knockout, where almost nobody picks him.
  assert.ok(stats.overall.chuck.wr > 54 && stats.modes.knockout.chuck.wr < 45);
  assert.ok(placed('knockout', 'chuck') < 2.5 && placed('hot-zone', 'chuck') >= 4.5);
  for (const m of mapsIn('knockout')) assert.ok(strength('chuck', m, null).value < -2, m);
});
test('a good win rate counts for less when few people play the brawler, and bans are not held against it', () => {
  assert.ok(specialist(0.1) < specialist(0.5) && specialist(0.5) < specialist(2)); assert.equal(specialist(5), 1);
  assert.ok(Math.abs(playRate({ pick: 1, ban: 50 }) - 2) < 1e-9); assert.equal(playRate(undefined), 0);
});
test('swapping the teams keeps every pick in its place and can be undone', () => {
  for (let n = 0; n <= 6; n++) for (const seat of [null, 0, 3, 4]) {
    const d = { ...state({ seat, bans: ['edgar'] }) }, pool = ['bo', 'colt', 'nori', 'bea', 'emz', 'ash'];
    for (let i = 0; i < n; i++) (ORDER[i] === 'F' ? d.allies : d.enemies).push(pool[i]);
    const s = swapSides(d);
    assert.deepEqual([s.side, s.allies, s.enemies, s.bans], ['second', d.enemies, d.allies, d.bans]);
    assert.equal(turn(s).mine, turn(d).done ? turn(s).mine : !turn(d).mine);
    assert.equal(s.seat, { 0: 1, 3: 2, 4: 5 }[seat] ?? null);
    assert.deepEqual(swapSides(s), d);
  }
});
test('upgrade ideas are the best brawlers you cannot bring yet, best first', () => {
  const order = tiers('all').flatMap((t) => t.list.map((x) => x.slug));
  const account = { brawlers: { [order[0]]: { power: 11 }, [order[1]]: { power: 9 }, [order[3]]: { power: 11 } } };
  assert.deepEqual(worthUpgrading(account, null, 3).map((x) => [x.slug, x.power]), [[order[1], 9], [order[2], 0], [order[4], 0]]);
});
test('the best counter really beats them, and the best target really loses', () => {
  for (const slug of Object.keys(stats.overall)) {
    const b = bestOf(slug);
    if (b.counter) assert.ok(matchup(slug, b.counter.slug).d < 0 && b.counter.slug !== slug, slug);
    if (b.prey) assert.ok(matchup(slug, b.prey.slug).d > 0, slug);
    assert.ok(stats.maps[b.map] && stats.modes[b.mode], slug);
  }
  assert.equal(bestOf('edgar').counter.slug, 'shelly');
});
