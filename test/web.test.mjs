import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stats, pastMaps, brawlers } from '../src/data.mjs';
import { ORDER } from '../src/engine.mjs';
import { freshness } from '../src/help.mjs';
import { toHash, fromHash } from '../web/share.mjs';
import { cleanAccount, cleanBattles } from '../src/account.mjs';
import { pack, unpack, join } from '../web/backup.mjs';
import { breakdown, upsert, setResult, record, clean, KEEP } from '../web/history.mjs';

const known = { maps: [...Object.keys(stats.maps), ...pastMaps], brawlers };

test('a draft survives being shared at every stage', () => {
  const pool = ['bo', 'colt', 'larry-lawrie', '8-bit', 'nori', 'mr-p'];
  for (const side of ['first', 'second']) for (let n = 0; n <= 6; n++) {
    const d = { map: 'safe-zone', side, bans: ['edgar', 'r-t'], allies: [], enemies: [] };
    for (let i = 0; i < n; i++) ((ORDER[i] === 'F') === (side === 'first') ? d.allies : d.enemies).push(pool[i]);
    const back = fromHash(toHash(d), known);
    for (const k of Object.keys(d)) assert.deepEqual(back[k], d[k]);
  }
});
test('broken links are refused', () => {
  for (const bad of ['', '#', '#m=nope&s=first', '#m=safe-zone', '#m=safe-zone&s=toString', '#m=safe-zone&s=first&u=notabrawler', '#m=safe-zone&s=first&b=bo&u=bo',
    '#m=safe-zone&s=first&t=bo', '#m=safe-zone&s=first&u=bo,colt', '#m=safe-zone&s=first&b=bo,colt,nori,emz,bibi,ash,bea', '#m=safe-zone&s=first&u=<img>'])
    assert.equal(fromHash(bad, known), null, bad);
});
test('history keeps one entry per draft and counts results', () => {
  const e = (id, edge, at = 1) => ({ id, at, map: 'safe-zone', side: 'first', allies: ['bo', 'emz', 'nori'], enemies: ['colt', 'ash', 'bea'], edge });
  let list = [];
  for (const [id, edge, res] of [['a', 5, 'won'], ['b', 8, 'lost'], ['c', -6, 'won'], ['d', 1, 'won'], ['e', 9, null]]) { list = upsert(list, e(id, edge)); if (res) list = setResult(list, id, res); }
  list = upsert(list, e('a', 5));
  assert.equal(list.length, 5);
  assert.equal(list.find((x) => x.id === 'a').result, 'won');
  const r = record(list);
  assert.deepEqual([r.all.won, r.all.lost, r.ahead.won, r.ahead.lost, r.behind.won, r.behind.lost], [3, 1, 1, 1, 1, 0]);
  assert.equal(setResult(list, 'a', 'won').find((x) => x.id === 'a').result, null);
  for (let i = 0; i < 150; i++) list = upsert(list, e(`x${i}`, 0, i + 2));
  assert.equal(list.length, KEEP);
  assert.deepEqual(clean([null, 7, { id: 'z' }, e('q', 2), { ...e('ok', 2), result: 'won' }], known).map((x) => x.id), ['ok']);
  assert.deepEqual(clean('junk', known), []);
});
test('a backup comes back the same, and junk files are refused', () => {
  const k = { ...known, ranks: Object.keys(stats.ranks) }, check = { cleanAccount, cleanBattles };
  const e = (id, result, at = 1) => ({ id, at, map: 'safe-zone', side: 'first', allies: ['bo', 'emz', 'nori'], enemies: ['colt', 'ash', 'bea'], edge: 2, result });
  const d = { rank: k.ranks[0], owned: ['bo', 'bea'], history: [e('a', 'won')], account: null, battles: [], favs: ['bo'], since: 5 };
  assert.deepEqual(unpack(pack(d), k, check), d);
  for (const bad of ['', '{', 'null', '[]', '{"app":"other","version":1}', '{"app":"pick-prophet","version":9}']) assert.equal(unpack(bad, k, check), null, bad);
  assert.deepEqual(unpack(pack({ rank: 'x', owned: 'bo', history: [{ id: 1 }], account: { tag: '<b>' }, battles: [1], since: 'z' }), k, check), { rank: '', owned: [], history: [], account: null, battles: [], favs: null, since: 0 });
  assert.deepEqual(join([e('a', null), e('b', 'lost', 3)], [e('a', 'won'), e('b', null, 3), e('c', null, 2)]).map((x) => [x.id, x.result]), [['b', 'lost'], ['c', null], ['a', 'won']]);
});
test('your stats count maps, your own brawler and tough opponents', () => {
  const e = (map, me, result, enemies = ['colt', 'ash', 'bea']) => ({ id: `${map}${me}${Math.random()}`, at: 1, map, side: null, allies: ['bo', 'emz', 'nori'], enemies, edge: 0, me, result });
  const b = breakdown([e('safe-zone', 'bo', 'won', ['tick', 'ash', 'bea']), e('safe-zone', 'bo', 'lost'), e('hideout', undefined, 'lost'), e('hideout', 'emz', null)]);
  assert.deepEqual(b.maps, [{ slug: 'safe-zone', won: 1, played: 2 }, { slug: 'hideout', won: 0, played: 1 }]);
  assert.deepEqual(b.you, [{ slug: 'bo', won: 1, played: 2 }]);
  assert.deepEqual(b.tough.map((x) => [x.slug, x.won, x.played]), [['colt', 0, 2], ['ash', 1, 3], ['bea', 1, 3]]);
  assert.equal(clean([{ ...e('hideout', 'tick', 'won') }], known)[0].me, undefined);
  assert.equal(clean([{ ...e('hideout', 'bo', 'won') }], known)[0].me, 'bo');
});
test('drafts on a map that left Ranked are kept and still open', () => {
  const e = { id: 'x', at: 1, map: 'pit-stop', side: 'first', allies: ['bo', 'emz', 'nori'], enemies: ['colt', 'ash', 'bea'], edge: 2, result: 'won' };
  assert.equal(clean([e, { ...e, map: 'nowhere' }], known).length, 1);
  assert.equal(fromHash('#m=pit-stop&s=first&u=bo', known).map, 'pit-stop');
});
test('the map screen says how fresh everything is', () => {
  const s = { built: '2026-12-31', season: { ends: '2027-01-21' } }, on = (d) => freshness(s, Date.parse(`${d}T18:00:00Z`));
  assert.equal(on('2027-01-03'), 'Ranked maps until 21 January. Stats from 31 December.');
  assert.match(on('2027-01-16'), /out of date/);
  assert.match(on('2027-01-21'), /new Ranked season started on 21 January/);
  assert.equal(freshness({ built: '2026-12-31' }, Date.parse('2027-01-01')), 'Stats from 31 December.');
});
