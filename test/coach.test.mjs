import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stats, brawlers } from '../src/data.mjs';
import { ORDER, rankAll, turn, compare, versus } from '../src/engine.mjs';
import { tiers, mapsIn, bestMaps, bestTrios, review, flip, botPick, botBans, project, guard } from '../src/coach.mjs';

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
    s.bans.push(...botBans(s, 3, rand));
    while (!turn(s).done) { const mine = turn(s).mine; (mine ? s.allies : s.enemies).push(botPick(mine ? s : flip(s), rand)); }
    const all = [...s.bans, ...s.allies, ...s.enemies];
    assert.equal(new Set(all).size, 10); assert.ok(all.every((b) => brawlers.includes(b)));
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
test('overall and mode tier lists are the average of their maps', () => {
  assert.equal(mapsIn('all').length, 24);
  assert.equal(mapsIn('heist').length, 4);
  assert.deepEqual(mapsIn('safe-zone'), ['safe-zone']);
  const value = (where, slug) => tiers(where).flatMap((t) => t.list).find((x) => x.slug === slug).value;
  for (const where of ['all', 'heist']) {
    const list = tiers(where).flatMap((t) => t.list);
    assert.equal(list.length, Object.keys(stats.overall).length);
    assert.ok(list.every((x, i) => !i || list[i - 1].value >= x.value));
    for (const b of ['bea', 'melodie', 'colt']) assert.ok(Math.abs(value(where, b) - mapsIn(where).reduce((s, m) => s + value(m, b), 0) / mapsIn(where).length) < 1e-9);
  }
});
