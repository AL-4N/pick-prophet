import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import worker, { slimBattle, Drafts } from '../worker/index.mjs';
import { KEEP, PAGE } from '../worker/drafts.mjs';
import { cleanTag, battleTime, readAccount, readBattles, mergeBattles, playable, comfort, matches, applyMatches, cleanAccount, cleanBattles, personal, mains, notDeleted } from '../src/account.mjs';
import { suggest, scorePick, compare, seats, yours } from '../src/engine.mjs';
import { brawlers, pretty } from '../src/data.mjs';

const TAG = '2PYLQG0';
const up = (slug) => pretty(slug).toUpperCase();
const someone = (slug, tag = '#OTHER') => ({ tag, name: 'Private Name', brawler: { id: 1, name: up(slug), power: 11, trophies: 5 } });
const battle = (time, us, them, result, o = {}) => ({ battleTime: time, event: { id: 1, mode: 'heist', map: 'Safe Zone' }, battle: { mode: 'heist', type: 'soloRanked', result, duration: 90, teams: [them.map((b) => someone(b)), us.map((b, i) => someone(b, i ? '#OTHER' : `#${TAG}`))], ...o } });
const profile = { tag: `#${TAG}`, name: 'Tester', trophies: 41234, club: { name: 'Secret Club' }, brawlers: brawlers.map((b, i) => ({ id: i, name: up(b), power: i % 3 ? 11 : 9, highestTrophies: i * 10, gadgets: [{}], starPowers: [{}], gears: [{}, {}] })) };
const log = { items: [battle('20261231T183500.000Z', ['bea', 'colt', 'bo'], ['nori', 'emz', 'ash'], 'victory')] };

const realFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = realFetch; });
const calls = [];
const upstream = (routes) => { calls.length = 0; globalThis.fetch = async (url, init) => { calls.push({ url, init }); const [status, body] = routes(String(url)); return new Response(JSON.stringify(body), { status }); }; };
const good = (u) => (u.endsWith('/battlelog') ? [200, log] : [200, profile]);
const env = (o = {}) => ({ BRAWL_API_KEY: ' test-key \n', ASSETS: { fetch: async () => new Response('page', { status: 404 }) }, ...o });
const ask = (path, e = env(), init) => worker.fetch(new Request(`https://x.test${path}`, init), e);
const quiet = async (f) => { const e = console.error; const seen = []; console.error = (...a) => seen.push(a.join(' ')); try { return [await f(), seen.join('\n')]; } finally { console.error = e; } };

test('a lookup returns only what the page needs, and never the key or other players', async () => {
  upstream(good);
  const res = await ask(`/api/player/${TAG.toLowerCase()}`);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('cache-control'), 'no-store');
  assert.equal(calls[0].url, `https://bsproxy.royaleapi.dev/v1/players/%23${TAG}`);
  assert.equal(calls[0].init.headers.authorization, 'Bearer test-key');
  assert.ok(['follow', 'manual'].includes(calls[0].init.redirect), 'Cloudflare Workers throws on any other value');
  const text = await res.text();
  for (const bad of ['test-key', 'Private Name', 'OTHER', 'Secret Club']) assert.ok(!text.includes(bad), bad);
  const body = JSON.parse(text);
  assert.deepEqual([body.name, body.brawlers.length, body.battles.length], ['Tester', brawlers.length, 1]);
  await ask(`/api/player/${TAG}`);
  assert.equal(calls.length, 2, 'second lookup should come from memory');
});
test('a lookup names the gadgets, Star Powers and gears you have, and the page reads them', async () => {
  const bea = { id: 1, name: 'BEA', power: 11, highestTrophies: 900, gadgets: [{ id: 2, name: 'RATTLED HIVE' }], starPowers: [{ id: 3, name: 'INSTA BEALOAD' }, { id: 4 }], gears: [{ id: 5, name: 'SHIELD', level: 3 }] };
  upstream((u) => (u.endsWith('/battlelog') ? [200, log] : [200, { ...profile, brawlers: [bea, { ...bea, name: 'COLT', gadgets: undefined }] }]));
  const body = await (await ask('/api/player/2PYLQ')).json();
  assert.deepEqual(body.brawlers[0].parts, { sp: ['INSTA BEALOAD'], gadget: ['RATTLED HIVE'], gears: ['SHIELD'] });
  const a = readAccount(body);
  assert.deepEqual(a.brawlers.bea.parts, { sp: ['instabeaload'], gadget: ['rattledhive'], gears: ['shield'] });
  assert.equal(a.brawlers.colt.parts.gadget, null, 'nothing is missing if the API did not say');
  assert.deepEqual(cleanAccount(a).brawlers.bea.parts, a.brawlers.bea.parts, 'it survives a backup');
  assert.deepEqual(readAccount({ ...body, brawlers: [{ name: 'BEA', power: 11, best: 1 }] }).brawlers.bea.parts, { sp: null, gadget: null, gears: null });
});
test('bad requests never reach Supercell', async () => {
  upstream(good);
  const got = [];
  for (const [p, e, i] of [['/api/player/HELLO'], ['/api/player/..%2f..%2fclubs'], ['/api/player/2PY?x=1/battlelog', env({ BRAWL_API_KEY: '' })], ['/api/other'], ['/api/player/2PYL', env(), { method: 'POST' }],
    ['/api/player/2PYL', env(), { headers: { 'sec-fetch-site': 'cross-site' } }], ['/api/player/2PYL', env({ LOOKUPS: { limit: async () => ({ success: false }) } })], ['/nope']]) got.push((await ask(p, e, i)).status);
  assert.deepEqual(got, [400, 400, 503, 404, 405, 403, 429, 404]);
  assert.equal(calls.length, 0);
});
test('every upstream failure becomes a clear error with nothing private in the logs', async () => {
  for (const [status, reason, want] of [[404, 'notFound', 'no-player'], [403, 'accessDenied.invalidIp', 'key-address'], [403, 'accessDenied', 'key-refused'], [429, 'requestThrottled', 'slow-down'], [503, 'inMaintenance', 'maintenance'], [500, 'unknown', 'no-answer']]) {
    upstream(() => [status, { reason }]);
    const [res, logged] = await quiet(() => ask('/api/player/8888'));
    assert.equal((await res.json()).error, want);
    assert.ok(!logged.includes('test-key') && !logged.includes('8888'));
  }
  globalThis.fetch = async (u, i) => { throw new Error(`offline ${u} ${i.headers.authorization}`); };
  const [down, note] = await quiet(() => ask('/api/player/8888'));
  assert.equal((await down.json()).error, 'no-answer');
  assert.ok(note.includes('offline') && !note.includes('test-key') && !note.includes('8888'), note);
  upstream((u) => (u.endsWith('/battlelog') ? [500, {}] : [200, profile]));
  const partial = await (await ask('/api/player/9999')).json();
  assert.deepEqual([partial.battles, partial.battlesOk], [[], false]);
});
test('battles that are not finished 3v3 games are skipped', () => {
  const b = battle('20261231T183500.000Z', ['bea', 'colt', 'bo'], ['nori', 'emz', 'ash'], 'victory');
  assert.equal(slimBattle(b, TAG).me, 'BEA');
  assert.equal(slimBattle({ ...b, battle: { ...b.battle, type: 'ranked' } }, TAG).ranked, false, '"ranked" is the trophy road, not Ranked');
  for (const x of [null, {}, { battle: { result: 'victory', players: [] } }, { ...b, battle: { ...b.battle, teams: [b.battle.teams[0]] } }]) assert.equal(slimBattle(x, TAG), null);
  assert.equal(slimBattle(b, '2222'), null);
});
test('tags and names are read correctly', () => {
  assert.deepEqual([cleanTag(' #2pylqgo '), cleanTag('hello'), cleanTag(''), cleanTag('#2P')], [TAG, null, null, null]);
  assert.equal(new Date(battleTime('20261231T183500.000Z')).toISOString(), '2026-12-31T18:35:00.000Z');
  const a = readAccount({ ...profile, tag: TAG, brawlers: [...profile.brawlers.map((b) => ({ name: b.name, power: b.power, best: b.highestTrophies, sp: 1, gadgets: 1, gears: 2 })), { name: 'BRAND NEW', power: 11, best: 1 }] });
  assert.equal(Object.keys(a.brawlers).length, brawlers.length);
  assert.ok(playable(a).every((b) => a.brawlers[b].power === 11) && playable(a).length < brawlers.length);
  assert.deepEqual(Object.keys(cleanAccount(JSON.parse(JSON.stringify(a))).brawlers), Object.keys(a.brawlers));
  for (const bad of [null, 5, {}, { tag: TAG }, { ...a, brawlers: null }, { ...a, tag: 'x' }]) assert.equal(cleanAccount(bad), null);
});

const acc = (o) => ({ name: 'T', tag: TAG, trophies: 1, at: 1, brawlers: Object.fromEntries(brawlers.map((b, i) => [b, { power: 11, best: 100 + i, sp: 1, gadgets: 1, gears: 2, ...o?.[b] }])) });
const played = (me, won, lost) => Array.from({ length: won + lost }, (_, i) => ({ at: i + me.length * 1000, map: 'safe-zone', ranked: true, result: i < won ? 'victory' : 'defeat', me, us: [me, 'bo', 'emz'], them: ['ash', 'nori', 'bibi'] }));
test('comfort rewards what you play well, without letting a short streak decide', () => {
  const c = comfort(acc({ colt: { best: 5000 }, bea: { best: 0 }, jessie: { gadgets: 0, sp: 0, gears: 0 }, nita: { gears: null, sp: null, gadgets: null } }), [...played('colt', 9, 1), ...played('piper', 1, 9)]);
  assert.ok(c.colt.value > 1.5 && c.bea.value < -1.5);
  assert.ok(Object.values(c).every((x) => x.value >= -5 && x.value <= 4));
  assert.ok(c.colt.notes.some((n) => /won 9 of your last 10/.test(n.text)));
  assert.ok(c.piper.notes.some((n) => /^Warning: you've won 1 of/.test(n.text)));
  assert.ok(c.jessie.notes.some((n) => /no gadget or Star Power or second gear/.test(n.text)));
  assert.ok(!c.nita.notes.some((n) => /has no/.test(n.text)), 'unknown is not the same as missing');
  const streak = comfort(acc(), played('colt', 3, 0)).colt.value - comfort(acc(), []).colt.value;
  assert.ok(streak > 0 && streak < 2, `3 wins moved it ${streak}`);
  assert.deepEqual(comfort({ brawlers: {} }, []), {});
});
test("a friend's account is scored the same as yours, with their name in the reasons", () => {
  const a = acc({ colt: { best: 5000 }, bea: { best: 0 }, jessie: { gadgets: 0 } }), b = [...played('colt', 9, 1), ...played('piper', 1, 9)], mine = comfort(a, b), kai = comfort(a, b, 'Kai');
  for (const slug of Object.keys(mine)) assert.equal(kai[slug].value, mine[slug].value, slug);
  const said = Object.values(kai).flatMap((x) => x.notes.map((n) => n.text));
  assert.ok(said.length > 20 && said.every((t) => !/\byou/i.test(t) && /Kai/.test(t)), said.find((t) => /\byou/i.test(t) || !/Kai/.test(t)));
  assert.match(kai.piper.notes.map((n) => n.text).join(), /^Warning: won 1 of the last 10 games Kai played with it|,Warning: won 1 of/);
});
test('in general leaves your account out, and my account puts it in', () => {
  const account = acc({ bea: { best: 9000 } }), me = comfort(account, []), owned = new Set(['bea', 'colt', 'bo']);
  const base = { map: 'safe-zone', side: 'first', seat: null, bans: [], allies: [], enemies: [], rank: null }, top = (on) => suggest({ ...base, ...personal(on, owned, me) }, 99).picks.map((p) => [p.slug, p.total]);
  assert.deepEqual(top(false), suggest({ ...base, owned: null, me: null }, 99).picks.map((p) => [p.slug, p.total]), 'the same as for someone with no account');
  assert.deepEqual(top(true).map(([b]) => b).sort(), ['bea', 'bo', 'colt']);
  assert.deepEqual(personal(true, new Set(), null), { owned: null, me: null });
  assert.equal(mains(account, 1)[0], 'bea');
});
test('your account only counts on your own pick', () => {
  const me = comfort(acc({ bea: { best: 9000 } }), []), owned = new Set(['bea', 'colt', 'bo']);
  const base = { map: 'safe-zone', side: 'first', bans: [], allies: [], enemies: [], rank: null, owned, me };
  assert.deepEqual([seats('first'), seats('second')], [[0, 3, 4], [1, 2, 5]]);
  assert.equal(suggest({ ...base, seat: 0 }, 99).picks.length, 3);
  assert.ok(suggest({ ...base, seat: 3 }, 99).picks.length > 90);
  assert.equal(scorePick('bea', { ...base, seat: 3 }).parts.you, 0);
  assert.equal(scorePick('bea', { ...base, seat: 0 }).parts.you, me.bea.value);
  const mid = { ...base, allies: ['nori'], enemies: ['chuck', 'emz'] };
  for (const [seat, i] of [[3, 0], [4, 1]]) { const p = suggest({ ...mid, seat }).pair.picks; assert.ok(owned.has(p[i]), `seat ${seat}: ${p}`); assert.notEqual(p[0], p[1]); }
  assert.ok(suggest({ ...mid, seat: null }).pair.picks.every((b) => owned.has(b)));
  const p = scorePick('bea', { ...base, seat: 0 });
  assert.ok(Math.abs(Object.values(p.parts).reduce((x, y) => x + y, 0) - p.total) < 1e-9);
  assert.equal(yours({ ...base, seat: undefined }), true);
});
test('rounds become matches, and results fill in without touching ones set by hand', () => {
  const T = battleTime('20261231T180000.000Z'), us = ['bea', 'colt', 'bo'], them = ['nori', 'emz', 'ash'];
  const r = (min, result, o = {}) => ({ at: T + min * 60e3, map: 'safe-zone', ranked: true, result, me: 'bea', us, them, ...o });
  const found = matches([r(9, 'victory'), r(2, 'victory'), r(5, 'defeat'), r(60, 'defeat'), r(90, 'victory', { ranked: false }), r(120, 'draw')]);
  assert.deepEqual(found.map((m) => [m.won, m.lost, m.result]), [[2, 1, 'won'], [0, 1, 'lost'], [0, 0, null]]);
  const draft = (id, min, result, o = {}) => ({ id, at: T + min * 60e3, map: 'safe-zone', side: 'first', allies: ['bo', 'bea', 'colt'], enemies: them, edge: 4, result, ...o });
  const edge = (m) => compare({ ...m, bans: [], rank: null }).edge;
  let h = applyMatches([draft('a', 0, null)], found.slice(0, 1), edge);
  assert.deepEqual([h.list.length, h.list[0].result, h.list[0].auto, h.filled, h.added], [1, 'won', true, 1, 0]);
  h = applyMatches(h.list, found.slice(0, 1), edge);
  assert.deepEqual([h.list.length, h.filled, h.added], [1, 0, 0]);
  assert.equal(applyMatches([draft('a', 0, 'lost')], found.slice(0, 1), edge).list[0].result, 'lost');
  // an early 1-0 that turns into 1-2 gets corrected
  const early = applyMatches([draft('a', 0, null)], matches([r(2, 'victory')]), edge).list;
  assert.equal(applyMatches(early, matches([r(2, 'victory'), r(5, 'defeat'), r(8, 'defeat')]), edge).list[0].result, 'lost');
  h = applyMatches([], found, edge);
  assert.deepEqual([h.added, h.list.length], [2, 2]);
  assert.equal(applyMatches(h.list, found, edge).added, 0);
  assert.ok(h.list.every((x) => x.me && x.allies.includes(x.me))); // so your stats know who you played
  assert.equal(applyMatches([draft('a', 0, null)], found.slice(0, 1), edge).list[0].me, found[0].me);
  assert.equal(mergeBattles([r(2, 'victory')], [r(2, 'victory'), r(5, 'defeat')]).length, 2);
  assert.equal(cleanBattles([r(1, 'victory'), null, { at: 1 }, r(2, 'win')]).length, 1);
});
test('a deleted draft does not come back from the battle log', () => {
  const m = { at: 1e12, map: 'hideout', allies: ['bo', 'emz', 'bea'], enemies: ['colt', 'ash', 'tick'] }, hour = 3600e3;
  assert.deepEqual(notDeleted([m], [{ ...m, at: m.at - hour, allies: ['bea', 'bo', 'emz'] }]), []);
  for (const other of [{ map: 'safe-zone' }, { at: m.at - 5 * hour }, { enemies: ['colt', 'ash', 'nita'] }]) assert.deepEqual(notDeleted([m], [{ ...m, ...other }]), [m]);
});
test('a real-looking lookup survives the whole trip', async () => {
  upstream(good);
  const raw = await (await ask('/api/player/2PP0')).json();
  assert.equal(raw.battles.length, 0, 'someone else\'s battles are dropped');
  const mine = { ...raw, battles: log.items.map((b) => slimBattle(b, TAG)) };
  const b = readBattles(mine);
  assert.deepEqual([b[0].me, b[0].map, b[0].them], ['bea', 'safe-zone', ['nori', 'emz', 'ash']]);
  for (const s of brawlers) assert.ok(readAccount(raw).brawlers[s], s);
});
test('a missing file shows the 404 page and is never kept by the browser', async () => {
  let asked;
  const ASSETS = { fetch: async (u) => { asked = new URL(u).pathname; return new Response('page', { headers: { 'cache-control': 'public, max-age=31536000, immutable', 'x-frame-options': 'DENY' } }); } };
  const res = await worker.fetch(new Request('https://site.test/v/abc/app.mjs'), env({ ASSETS }));
  assert.deepEqual([asked, res.status, res.headers.get('cache-control'), res.headers.get('x-frame-options'), await res.text()], ['/404', 404, 'no-store', 'DENY', 'page']);
});

// ---------- everyone's drafts ----------
const shared = () => {
  const db = new DatabaseSync(':memory:');
  const box = new Drafts({ storage: { sql: { exec: (q, ...p) => { const rows = db.prepare(q).all(...p); return { toArray: () => rows }; } } } });
  return env({ DRAFTS: { idFromName: (n) => n, get: () => ({ fetch: (url, init) => box.fetch(new Request(url, init)) }) } });
};
const key = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const LINK = '#m=safe-zone&s=first&b=edgar&u=bea,colt,bo&t=nori,emz,ash';
const send = (e, body, method = 'PUT') => ask('/api/drafts', e, { method, body: typeof body === 'string' ? body : JSON.stringify(body) });
const list = async (e, q = '') => (await ask(`/api/drafts${q}`, e)).json();

test('a shared draft shows up, can get a result, and only its own key takes it down', async () => {
  const e = shared();
  assert.deepEqual(await list(e), { drafts: [], more: false });
  const { id } = await (await send(e, { key: key(1), link: LINK, rank: 'masters', result: null, name: 'Tester', tag: TAG })).json();
  await send(e, { key: key(2), link: LINK.replace('safe-zone', 'hideout'), rank: 'nope' });
  assert.equal((await (await send(e, { key: key(1), link: LINK, rank: 'masters', result: 'won' })).json()).id, id, 'same key, same place in the list');
  const { drafts } = await list(e);
  assert.deepEqual(drafts.map((x) => [x.link.slice(0, 11), x.rank, x.result]), [['#m=hideout&', '', null], ['#m=safe-zon', 'masters', 'won']]);
  assert.deepEqual(Object.keys(drafts[0]).sort(), ['at', 'id', 'link', 'rank', 'result'], 'the key and anything extra stay private');
  assert.equal((await list(e, '?map=hideout')).drafts.length, 1);
  await send(e, { key: key(3) }, 'DELETE');
  assert.equal((await list(e)).drafts.length, 2);
  await send(e, { key: key(1) }, 'DELETE');
  assert.deepEqual((await list(e)).drafts.map((x) => x.link.slice(0, 10)), ['#m=hideout']);
});
test('only real finished drafts get in', async () => {
  const e = shared();
  for (const bad of ['', 'x'.repeat(2000), 'null', '[]', '{"key":5}', { key: 'short', link: LINK }, { key: key(1) }, { key: key(1), link: 7 },
    ...['#m=nowhere', LINK.replace('ash', 'colt'), LINK.replace(',ash', ''), LINK.replace('ash', 'rude-word'), `${LINK}<script>`].map((link) => ({ key: key(1), link }))]) assert.equal((await send(e, bad)).status, 400, JSON.stringify(bad).slice(0, 80));
  assert.equal((await send(e, '{"key":"x"}', 'DELETE')).status, 400);
  assert.equal((await list(e)).drafts.length, 0);
  for (const q of ['?map=nowhere', '?before=x', "?map=hideout'--"]) assert.equal((await ask(`/api/drafts${q}`, e)).status, 400, q);
  assert.equal((await ask('/api/drafts', e, { method: 'POST', body: '{}' })).status, 405);
  assert.equal((await ask('/api/drafts', e, { headers: { 'sec-fetch-site': 'cross-site' } })).status, 403);
  assert.equal((await send({ ...e, POSTS: { limit: async () => ({ success: false }) } }, { key: key(1), link: LINK })).status, 429);
  assert.equal((await ask('/api/drafts')).status, 503, 'no database yet');
});
test('the list comes in pages and forgets the oldest drafts', async () => {
  const e = shared();
  for (let i = 0; i < KEEP + 5; i++) await send(e, { key: key(i), link: LINK });
  const first = await list(e), second = await list(e, `?before=${first.drafts.at(-1).id}`);
  assert.deepEqual([first.drafts.length, first.more, second.drafts[0].id], [PAGE, true, first.drafts.at(-1).id - 1]);
  const last = await list(e, `?before=${first.drafts[0].id - KEEP + 4}`);
  assert.deepEqual([last.drafts.length, last.more], [3, false]);
});
