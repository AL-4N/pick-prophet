import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stats, brawlers } from '../src/data.mjs';
import { ORDER, rankAll, turn, compare } from '../src/engine.mjs';
import { tiers, bestMaps, bestTrios, review, flip, botPick, botBans } from '../src/coach.mjs';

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
