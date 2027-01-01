import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stats, traits, mapTraits, mapInfo, pastMaps, rateNew, brawlers } from '../src/data.mjs';
import { matchup, realMatchup } from '../src/matchups.mjs';
import { risk, suggest, suggestBans, scorePick, compare, turn, stack, ORDER } from '../src/engine.mjs';
import { findBrawler, findMap, findSeveral } from '../src/names.mjs';

const state = (o = {}) => ({ map: 'safe-zone', side: 'first', bans: [], allies: [], enemies: [], rank: null, owned: null, ...o });

test('matchups mirror each other', () => {
  for (const a of brawlers) for (const b of brawlers) if (a < b) assert.ok(Math.abs(matchup(a, b).d + matchup(b, a).d) < 1e-9, `${a}/${b}`);
});
test('draft order is 1-2-2-1', () => {
  assert.equal(ORDER.join(''), 'FSSFFS');
  assert.deepEqual([turn(state()).mine, turn(state()).enemyLeft], [true, 3]);
  const second = turn(state({ side: 'second', enemies: ['colt'] }));
  assert.deepEqual([second.mine, second.streak, second.enemyLeft], [true, 2, 2]);
  assert.equal(turn(state({ side: 'second', enemies: ['colt', 'bo', 'emz'], allies: ['nori', 'bibi'] })).enemyLeft, 0);
});
test('never suggests taken or unowned brawlers', () => {
  const s = state({ bans: ['nori', 'melodie'], allies: ['colt'], enemies: ['chuck', 'bibi'] });
  const names = suggest(s, 200).picks.map((p) => p.slug);
  for (const x of ['nori', 'melodie', 'colt', 'chuck', 'bibi']) assert.ok(!names.includes(x));
  const owned = new Set(['shelly', 'bull', 'nita']);
  assert.deepEqual(new Set(suggest(state({ owned }), 200).picks.map((p) => p.slug)), owned);
});
test('last pick carries no counter risk, first pick does', () => {
  assert.equal(scorePick('bea', state({ side: 'second', enemies: ['colt', 'bo', 'emz'], allies: ['nori', 'bibi'] })).parts.risk + 0, 0);
  assert.ok(scorePick('bea', state()).parts.risk < 0);
  const s = state(), full = risk('bea', s, 3, new Set());
  assert.ok(Math.abs(scorePick('bea', s).parts.risk + full.value / 2) < 1e-9, 'half of it is already in the win rates');
});
test('a known counter gains score when its target is on the enemy team', () => {
  let checked = 0;
  for (const a of Object.keys(stats.overall)) for (const [b, m] of Object.entries(stats.brawlers[a].strong)) {
    if (m.games < 3000 || !stats.overall[b] || realMatchup(a, b).d < 2) continue;
    const s = state({ side: 'second', enemies: [b] });
    assert.ok(scorePick(a, s).parts.counter > 0, `${a} into ${b}`); checked++;
  }
  assert.ok(checked > 100);
});
test('score is the sum of its parts and swapping teams flips the comparison', () => {
  const s = state({ allies: ['nori', 'bibi', 'colt'], enemies: ['chuck', 'bo', 'emz'] });
  const p = scorePick('jessie', state({ allies: ['nori'], enemies: ['chuck', 'bo'] }));
  assert.ok(Math.abs(Object.values(p.parts).reduce((x, y) => x + y, 0) - p.total) < 1e-9);
  assert.ok(Math.abs(compare(s).edge + compare({ ...s, allies: s.enemies, enemies: s.allies }).edge) < 1e-9);
});
test('every map and draft stage gives five picks with reasons', () => {
  const pool = ['bo', 'colt', 'emz', 'bibi', 'nori', 'piper'];
  for (const map of [...Object.keys(stats.maps), ...pastMaps]) for (const side of ['first', 'second']) {
    const s = state({ map, side });
    for (let i = 0; i < 6; i++) {
      if (turn(s).mine) for (const p of suggest(s).picks) { assert.ok(Number.isFinite(p.total)); assert.ok(p.reasons.length, `${map} ${p.slug}`); }
      (turn(s).mine ? s.allies : s.enemies).push(pool[i]);
    }
    assert.ok(suggestBans(state({ map })).length === 6);
  }
});
test('quick typing finds the right name', () => {
  for (const [q, want] of [['mr p', 'mr-p'], ['8bit', '8-bit'], ['primo', 'el-primo'], ['larry', 'larry-lawrie'], ['tf', 'thunder-frogs'], ['edg', 'edgar'], ['melodei', 'melodie'], ['starr', 'starr-nova'], ['max', 'max'], ['bo', 'bo']]) assert.equal(findBrawler(q).slug, want, q);
  for (const [q, want] of [["belle's", 'belles-rock'], ['safe', 'safe-zone'], ['beetles', 'dueling-beetles'], ['out in', 'out-in-the-open']]) assert.equal(findMap(q).slug, want, q);
  for (const [q, want] of [['beles', 'belles-rock'], ['duleing', 'dueling-beetles'], ['kabom', 'kaboom-canyon']]) assert.equal(findMap(q).slug, want, `${q}: a typo in half a name`);
  for (const [q, want] of [['mandi', 'mandy'], ['snady', 'sandy'], ['mand', 'mandy'], ['larry and lawrie', 'larry-lawrie'], ['edagr', 'edgar']]) assert.equal(findBrawler(q).slug, want, q);
  assert.deepEqual([findBrawler('zzzz').slug, findMap('xqwv').slug, findBrawler('xy').slug], [undefined, undefined, undefined]);
  assert.ok(findBrawler('b').options.length > 5);
});
test('several names at once, with nicknames, and the rest reported back', () => {
  const free = brawlers.filter((b) => b !== 'nori');
  assert.deepEqual(findSeveral('edgar, mrp ,TF,, edgar; zzz, nori', free), { found: ['edgar', 'mr-p', 'thunder-frogs'], unknown: ['zzz', 'nori'] });
  assert.deepEqual(findSeveral(' , ', free), { found: [], unknown: [] });
});
test('a skipped brawler leaves your suggestions and nothing else changes', () => {
  const s = { map: 'safe-zone', side: 'first', seat: null, bans: [], allies: [], enemies: [], rank: null, owned: null, me: null }, all = suggest(s, 200).ranked, top = all[0].slug;
  const left = suggest({ ...s, skip: [top] }, 200).ranked;
  assert.deepEqual(left.map((p) => [p.slug, p.total]), all.slice(1).map((p) => [p.slug, p.total]));
});
test('overlapping counters add less each time', () => {
  assert.ok(stack([6, 6, 6]) < 18 * 0.7);
  assert.ok(stack([6, 6]) > stack([6]));
  assert.ok(Math.abs(stack([4, -4])) < 1e-9);
});
test('never sells a trio whose third member is banned or taken', () => {
  let seen = 0;
  for (const [map, m] of Object.entries(stats.maps)) for (const { team: [a, b, c] } of m.trios) {
    const open = scorePick(b, state({ map, allies: [a], enemies: ['shelly', 'poco'] }));
    if (open.trio.trio) seen++;
    for (const s of [{ bans: [c] }, { enemies: [c, 'poco'] }]) {
      const p = scorePick(b, state({ map, allies: [a], enemies: ['shelly', 'poco'], ...s }));
      assert.ok(!p.trio.trio?.team.includes(c), `${map}: ${a}, ${b}, ${c}`);
    }
  }
  assert.ok(seen > 50);
});
test('new brawlers and maps get average ratings, and rows by hand win', () => {
  assert.equal(traits['test-brawler'].role, 'tank');
  assert.ok(traits['test-brawler'].tank < traits['test-brawler'].shred + 5 && traits['test-brawler'].conf === 0 && brawlers.includes('test-brawler'));
  assert.ok(Number.isFinite(scorePick('test-brawler', state({ enemies: ['colt'] })).total));
  assert.deepEqual([pastMaps, mapInfo('pit-stop').mode], [['pit-stop'], 'heist']);
  const t = { a: { slug: 'a', role: 'tank', range: 2 }, b: { slug: 'b', role: 'tank', range: 4 } }, m = { x: { slug: 'x', open: 5, wall: 1, bush: 3, tip: 'hi' } };
  rateNew(t, m, { a: 'support', c: 'tank' }, { x: 'heist', y: 'heist', z: 'bounty' });
  assert.deepEqual([t.a.role, t.c.range, m.x.tip, m.y.open, m.z.open], ['tank', 3, 'hi', 5, 3]);
});
