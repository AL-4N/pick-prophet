import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stats, pastMaps, brawlers } from '../src/data.mjs';
import { ORDER } from '../src/engine.mjs';
import { freshness } from '../src/help.mjs';
import { toHash, fromHash, toText } from '../web/share.mjs';
import { cleanAccount, cleanBattles } from '../src/account.mjs';
import { pack, unpack, join, cleanNotes, NOTE } from '../web/backup.mjs';
import { cleanPerson, cleanFriends, nameOf, MAX_FRIENDS } from '../web/people.mjs';
import { nextJob, forFeed, readFeed, alreadySent } from '../web/feed.mjs';
import { breakdown, form, upsert, setResult, record, clean, KEEP } from '../web/history.mjs';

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
test('a draft as text has both teams, the bans and who is ahead', () => {
  const d = { map: 'safe-zone', side: 'second', bans: [], allies: ['bo'], enemies: ['mr-p', 'colt'] };
  assert.equal(toText(d, { name: (x) => x.toUpperCase(), mode: 'heist', edge: -2.04, url: 'https://x.test/#m' }), 'SAFE-ZONE (HEIST), they picked first\nUs: BO\nThem: MR-P, COLT\nDraft score: -2.0 for us\nhttps://x.test/#m');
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
const friend = (tag, o = {}) => ({ account: { name: 'Kai', tag, trophies: 1, at: 1, brawlers: { bo: { power: 11, best: 900 } }, before: [] }, battles: [], owned: ['bo'], favs: ['bo'], rank: '', ...o });
test('each saved account keeps its own things, and nobody is saved twice', () => {
  const k = { ...known, ranks: Object.keys(stats.ranks) }, check = { cleanAccount, cleanBattles };
  const list = [friend('2PP', { rank: k.ranks[0] }), friend('8QQ', { owned: ['bea', 'nobody'], favs: [] })];
  assert.deepEqual(cleanFriends(JSON.parse(JSON.stringify(list)), k, check).map((f) => [f.account.tag, f.owned, f.favs, f.rank]), [['2PP', ['bo'], ['bo'], k.ranks[0]], ['8QQ', ['bea'], [], '']]);
  assert.deepEqual(cleanFriends([...list, friend('2PP')], k, check, '8QQ').map((f) => f.account.tag), ['2PP'], 'your own account is not also a friend');
  assert.equal(cleanFriends(Array.from({ length: 30 }, (_, i) => friend(`2P${'0289PYLQGR'[i % 10]}${'0289PYLQGR'[Math.floor(i / 10)]}`)), k, check).length, MAX_FRIENDS);
  for (const bad of [null, 'x', {}, [null, 5, {}, { account: { tag: '<b>' } }, { owned: ['bo'] }]]) assert.deepEqual(cleanFriends(bad, k, check), []);
  assert.deepEqual(cleanPerson({ owned: 'bo', rank: 'x', battles: [1] }, k, check), { account: null, battles: [], owned: ['bo'], favs: [], rank: '' });
  assert.deepEqual([nameOf({ name: ' ', tag: '2PP' }), nameOf({ name: 'Kai', tag: '2PP' })], ['#2PP', 'Kai']);
});
test('a backup comes back the same, and junk files are refused', () => {
  const k = { ...known, ranks: Object.keys(stats.ranks) }, check = { cleanAccount, cleanBattles };
  const e = (id, result, at = 1) => ({ id, at, map: 'safe-zone', side: 'first', allies: ['bo', 'emz', 'nori'], enemies: ['colt', 'ash', 'bea'], edge: 2, result });
  const d = { rank: k.ranks[0], owned: ['bo', 'bea'], history: [e('a', 'won')], account: null, battles: [], view: 'all', favs: ['bo'], friends: [friend('2PP')], notes: { hideout: 'ban Bea' }, since: 5 };
  assert.deepEqual(unpack(pack(d), k, check), d);
  for (const bad of ['', '{', 'null', '[]', '{"app":"other","version":1}', '{"app":"pick-prophet","version":9}']) assert.equal(unpack(bad, k, check), null, bad);
  assert.deepEqual(unpack(pack({ rank: 'x', owned: 'bo', history: [{ id: 1 }], account: { tag: '<b>' }, battles: [1], since: 'z' }), k, check), { rank: '', owned: [], history: [], account: null, battles: [], view: 'me', favs: null, friends: [], notes: {}, since: 0 });
  assert.deepEqual(join([e('a', null), e('b', 'lost', 3)], [e('a', 'won'), e('b', null, 3), e('c', null, 2)]).map((x) => [x.id, x.result]), [['b', 'lost'], ['c', null], ['a', 'won']]);
});
test('notes are kept per map, and anything else is dropped', () => {
  assert.deepEqual(cleanNotes({ hideout: 'x'.repeat(NOTE + 50), 'safe-zone': '  ', nowhere: 'hi', 'hard-rock-mine': 7 }, known.maps), { hideout: 'x'.repeat(NOTE) });
  for (const bad of [null, 'text', [1, 2], 5]) assert.deepEqual(cleanNotes(bad, known.maps), {});
});
test('today only counts today, and a run stops at the first different result', () => {
  const now = new Date(2026, 11, 31, 15).getTime(), hour = 3600e3, x = (ago, result) => ({ at: now - ago * hour, result });
  assert.deepEqual(form([x(30, 'won'), x(1, 'won'), x(3, 'won'), x(0.5, null), x(5, 'lost')], now), { won: 2, lost: 1, run: 2, last: 'won' });
  assert.deepEqual(form([x(30, 'lost'), x(40, 'lost')], now), { won: 0, lost: 0, run: 2, last: 'lost' });
  assert.deepEqual(form([], now), { won: 0, lost: 0, run: 0, last: null });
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

test('the browser sends each shared draft once, again when it changes, and takes removed ones down first', () => {
  const x = { id: 'a', at: 1, map: 'hideout', side: 'first', bans: ['edgar'], allies: ['bo', 'emz', 'bea'], enemies: ['colt', 'ash', 'tick'], edge: 1, me: 'bo', rank: 'mythic', result: null, pub: '00000000-0000-4000-8000-000000000001' };
  const quiet = { ...x, id: 'b', pub: undefined };
  const job = nextJob({ history: [quiet, x], sent: {}, drop: [] });
  assert.deepEqual([job.method, job.body], ['PUT', { key: x.pub, link: '#m=hideout&s=first&b=edgar&u=bo,emz,bea&t=colt,ash,tick', rank: 'mythic', result: null }]);
  const sent = { [x.pub]: { what: job.what, id: 9 } };
  assert.equal(nextJob({ history: [quiet, x], sent, drop: [] }), null);
  assert.equal(nextJob({ history: [x], sent: alreadySent([x, quiet]), drop: [] }), null, 'a loaded backup is not sent twice');
  assert.equal(nextJob({ history: [{ ...x, result: 'won' }], sent, drop: [] }).body.result, 'won');
  assert.deepEqual(nextJob({ history: [{ ...x, result: 'won' }], sent, drop: ['k'] }), { method: 'DELETE', body: { key: 'k' } });
  assert.equal(nextJob({ history: [{ ...x, side: null }], sent: {}, drop: [] }), null, 'battle log matches are never sent');
  const row = { id: 9, at: 5, link: forFeed(x).link, rank: 'mythic', result: 'won' };
  const all = { ...known, ranks: ['mythic'] };
  assert.deepEqual(readFeed({ drafts: [row, { ...row, link: '#m=nowhere' }, { ...row, id: 'x' }, null, { ...row, rank: 'god', result: 'maybe' }] }, all).map((d) => [d.map, d.allies.length, d.rank, d.result]), [['hideout', 3, 'mythic', 'won'], ['hideout', 3, '', null]]);
  for (const bad of [null, {}, { drafts: 5 }]) assert.deepEqual(readFeed(bad, all), []);
});
test('a shared draft keeps its key when it is saved again or cleaned, and a broken key is dropped', () => {
  const x = { id: 'a', at: 1, map: 'hideout', side: 'first', bans: ['edgar'], allies: ['bo', 'emz', 'bea'], enemies: ['colt', 'ash', 'tick'], edge: 1, rank: '', result: 'won', pub: '00000000-0000-4000-8000-000000000001' };
  const { pub, result, ...again } = x;
  assert.deepEqual([upsert([x], again)[0].pub, upsert([x], again)[0].result], [pub, 'won']);
  assert.deepEqual(clean([x], known), [x]);
  const [bad] = clean([{ ...x, pub: 'nope', bans: ['zzz'], rank: 4 }], known);
  assert.ok(!('pub' in bad) && !('bans' in bad) && !('rank' in bad));
});
