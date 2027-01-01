import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readPool, readIndex, readCounters, thirdThursday } from '../scripts/pages.mjs';
import { problems } from '../scripts/check-data.mjs';
import { mapScores, modeScores, startFrom } from '../scripts/mapstats.mjs';
import { SITES, match, usable, average, recent, ninjaList, blend } from '../scripts/tierlists.mjs';
import { pointsAt, banBonus } from '../src/tierpoints.mjs';
import { why, late } from '../scripts/due.mjs';
import { agent } from '../scripts/auto-setup.mjs';

const load = (f) => JSON.parse(readFileSync(new URL(`data/${f}`, import.meta.url), 'utf8'));
const good = load('stats.json'), model = load('model.json');
const changed = (edit) => { const d = structuredClone(good); edit(d); return d; };
const found = (edit, last = good) => problems(changed(edit), model, last).join('\n');

test('reads the map pool and when the season ends', () => {
  const page = (n, unit = 'days') => `<a class="x" href="/maps/knockout/belles-rock"><img src="a.png"></a><a href="/maps/knockout/belles-rock">Belle&#x27;s Rock</a><a href="/maps/heist/safe-zone">Safe Zone</a>
    <h2>Ranked season <!-- -->52</h2><p>Ends in <!-- -->${n} ${unit}</p><p>24 maps in the pool</p>`;
  const p = readPool(page(21), Date.parse('2026-12-31T18:17:00Z'));
  assert.deepEqual(p, { maps: { 'belles-rock': 'knockout', 'safe-zone': 'heist' }, names: { 'belles-rock': "Belle's Rock", 'safe-zone': 'Safe Zone' }, size: 24, ends: '2027-01-21' });
  assert.equal(readPool(page(20), Date.parse('2027-01-01T03:00:00Z')).ends, '2027-01-21');
  assert.equal(readPool(page(5, 'hours'), Date.parse('2027-01-21T02:00:00Z')).ends, '2027-01-21');
  assert.deepEqual(readPool('<p>Something else</p><a href="/maps/heist/x">&lt;b&gt;</a>'), { maps: { x: 'heist' }, names: {}, size: null, ends: null });
  assert.deepEqual([[2026, 11], [2027, 0], [2027, 1], [2027, 3]].map(([y, m]) => new Date(thirdThursday(y, m)).toISOString().slice(0, 10)), ['2026-12-17', '2027-01-21', '2027-02-18', '2027-04-15']);
});
test('reads each brawler\'s class and picture number', () => {
  const card = (slug, name, id, role) => `<a style="x" href="/brawlers/${slug}"><img alt="${name}" src="https://cdn.brawlify.com/brawlers/borders/${id}.png"/><img src="/icons/class-${role}.png"/></a>`;
  const list = readIndex(card('ruby', 'RUBY', 16000113, 'damage-dealer') + card('larry-lawrie', 'LARRY &amp; LAWRIE', 16000077, 'artillery') + card('buzz-lightyear', 'BUZZ', 1, 'tank') + card('odd', 'ODD', 2, 'wizard'));
  assert.deepEqual(list, { ruby: { id: 16000113, role: 'damage', name: 'RUBY' }, 'larry-lawrie': { id: 16000077, role: 'artillery', name: 'LARRY & LAWRIE' } });
});
test('reads Ranked counters from the right side, with the days they cover', () => {
  const row = (n, name, games, wr, edge) => `<li><a href="/x"><span>${n}</span> <span>${name}</span> <span>${games} Ranked games against Thunder Frogs</span> <span>${wr}%</span> <span>${edge} vs expected</span></a></li>`;
  const page = `<p>From real Ranked battles over the last <!-- -->21<!-- --> days, every rank.</p><h2>Best counters</h2>${row(1, 'Bolt', '3,147', '58.8', '+ 5.6')}${row(2, '8-Bit', '351', '53.0', '+ 6.6')}
    <h2>Don&#x27;t pick into Thunder Frogs</h2>${row(1, 'Larry &amp; Lawrie', '293', '32.8', '− 12.6')}<h2>Counters at your rank</h2>${row(1, 'Ash', '90', '51.2', '+ 9.9')}`;
  assert.deepEqual(readCounters(page, Date.parse('2026-12-31T19:00:00Z')), { since: '2026-12-10', list: [
    { name: 'Bolt', games: 3147, edge: -5.6 }, { name: '8-Bit', games: 351, edge: -6.6 }, { name: 'Larry & Lawrie', games: 293, edge: 12.6 }] });
  assert.deepEqual(readCounters('<p>Something else</p>'), { since: null, list: [] });
});
test('good data may be published, including a new season with almost no games yet', () => {
  assert.deepEqual(problems(good, model, good), []);
  assert.deepEqual(problems(good, model, null), []);
  assert.equal(found((d) => { delete d.maps['safe-zone']; d.maps['new-place'] = { mode: 'heist', battles: 40, top: {}, trios: [], duels: [] }; }), '');
});
test('broken data is never published', () => {
  const cases = {
    'maps in the pool': (d) => { for (const m of Object.keys(d.maps).slice(4)) delete d.maps[m]; },
    'the page says 24 maps': (d) => { delete d.maps['safe-zone']; },
    'map name': (d) => { d.maps['<img>'] = d.maps['safe-zone']; delete d.maps['safe-zone']; },
    'impossible win rate': (d) => { Object.values(d.maps['safe-zone'].top)[0].wr = NaN; },
    'impossible number': (d) => { d.overall.colt.wr = 5; },
    'brawlers have Ranked stats': (d) => { d.overall = Object.fromEntries(Object.entries(d.overall).slice(0, 50)); },
    'brawlers disappeared': (d) => { for (const b of Object.keys(d.overall).slice(0, 5)) delete d.overall[b]; },
    'lost all their matchups': (d) => { for (const b of Object.keys(d.overall).slice(0, 5)) d.brawlers[b] = { strong: {}, weak: {}, mates: {} }; },
    'down from': (d) => { for (const b of Object.keys(d.brawlers)) d.brawlers[b].strong = {}; },
    'win rates moved': (d) => { for (const b of Object.values(d.overall)) b.wr += b.wr > 50 ? 8 : -8; },
    'rank list': (d) => { d.ranks.masters = {}; },
    'stats for only': (d) => { d.modes.heist = {}; },
    'older than': (d) => { d.built = '2026-01-01'; },
    'too few games': (d) => { for (const b of Object.values(d.overall)) b.games = 10; },
    'counters use old games': (d) => { d.counters = { since: '2026-11-01' }; },
    'or do not say which days': (d) => { d.counters = { since: null }; },
    'a counter has an impossible number': (d) => { d.brawlers.colt.strong = { bea: { d: -4, games: 500 } }; },
    'lost most of its stats': (d) => { d.maps['safe-zone'].top = {}; },
  };
  for (const [text, edit] of Object.entries(cases)) assert.match(found(edit), new RegExp(text));
  assert.match(problems(good, { ...model, accuracy: 0.5 }, good).join(), /right winner only 50%/);
});
test('reads each tier list, and leaves out a page it can no longer read', () => {
  const read = (name, html) => match(SITES.find((s) => s.name === name).read(html), ['mr-p', 'chuck', 'larry-lawrie', '8-bit']);
  const want = { 'mr-p': 5, chuck: 4 };
  assert.deepEqual(read('BrawlZone', 'self.__next_f.push([1,"{\\"id\\":1,\\"name\\":\\"MR. P\\",\\"href\\":\\"/brawlers/mr-p\\",\\"tier\\":\\"S\\"},{\\"href\\":\\"/brawlers/chuck\\",\\"tier\\":\\"A\\"}"])'), want);
  assert.deepEqual(read('BrawlLab', '<h3>S tier (1)</h3><a href="/brawlers/mr-p">x</a><h3>A tier (1)</h3><a href="/brawlers/chuck">x</a><h2>More</h2><a href="/brawlers/8-bit">x</a>'), want);
  assert.deepEqual(read('DraftMeta', '<div class="dm-tlb-row"><span>S</span><ul><a class="dm-tlb-tile" aria-label="Mr. P"></ul></div><div class="dm-tlb-row"><span>A</span><ul><a class="dm-tlb-tile" aria-label="Chuck"></ul></div>'), want);
  const slugs = Array.from({ length: 100 }, (_, i) => `b${i}`), list = Object.fromEntries(slugs.map((s, i) => [s, 1 + (i % 5)]));
  assert.ok(usable(list, slugs));
  assert.ok(!usable(Object.fromEntries(slugs.slice(0, 40).map((s, i) => [s, 1 + (i % 5)])), slugs));
  assert.ok(!usable(Object.fromEntries(slugs.map((s) => [s, 5])), slugs));
  // The second list counts twice. Nobody gets a place from a single ordinary list.
  assert.deepEqual(average([[{ a: 5, b: 1 }, 1], [{ a: 2, c: 3 }, 2]], ['a', 'b', 'c']), { a: 3, c: 3 });
});
test('win rates become tier points, best first, and only for the ranks asked for', () => {
  assert.ok(pointsAt(0) === 5 && pointsAt(1) === 1);
  for (const [place, points] of [[0.1, 4.5], [0.28, 3.5], [0.54, 2.5], [0.79, 1.5]]) assert.ok(Math.abs(pointsAt(place) - points) < 1e-9, `${place}`);
  for (let p = 0; p < 1; p += 0.01) assert.ok(pointsAt(p) >= pointsAt(p + 0.01), `${p}`);
  const row = (brawler, rankedRank, winRate, picks) => ({ brawler, rankedRank, winRate, picks });
  const rows = [row('MR. P', 14, 0.6, 9000), row('MR. P', 20, 0.45, 9000), row('LARRY & LAWRIE', 14, 0.5, 9000), row('LARRY & LAWRIE', 20, 0.58, 9000), row('CHUCK', 14, 0.9, 20), row('NOBODY', 14, 0.9, 9000), row('CHUCK', 14, 7, 9000)];
  const slugs = ['mr-p', 'larry-lawrie', 'chuck'];
  assert.deepEqual(Object.keys(ninjaList(rows, slugs, [13, 15])), ['mr-p', 'larry-lawrie'], 'too few picks, unknown names and impossible numbers are left out');
  assert.deepEqual(Object.keys(ninjaList(rows, slugs, [19, 22])), ['larry-lawrie', 'mr-p']);
});
test('half of a tier comes from the rank, and heavily banned brawlers move up', () => {
  assert.deepEqual([5, 20, 39, 40, 66].map(banBonus), [0, 0.5, 0.5, 1, 1]);
  assert.deepEqual(blend({ a: 5, b: 3, c: 4.8 }, { a: 4, c: 4.8 }, { a: { ban: 12 }, b: { ban: 21 }, c: { ban: 66 } }), { a: 4.5, b: 3.5, c: 5 });
});
test('map scores compare a map with the others of its mode, and few picks count for little', () => {
  const maps = { a: 'heist', b: 'heist', c: 'bounty' }, row = (map, brawler, winRate, picks = 1e6) => ({ map, brawler, winRate, picks });
  const s = mapScores([row('A', '8-BIT', 0.56), row('B', '8-BIT', 0.48), row('A', 'R-T', 0.48), row('B', 'R-T', 0.56), row('A', 'Nobody', 0.9), row('C', 'R-T', 0.6)], maps, ['8-bit', 'r-t']);
  assert.deepEqual(s, { a: { '8-bit': 3, 'r-t': -3 }, b: { '8-bit': -3, 'r-t': 3 } }); // 4 points off its usual, three quarters kept. A mode with one map has nothing to compare.
  const few = mapScores([row('A', '8-BIT', 0.56, 1500), row('B', '8-BIT', 0.48, 1500), row('A', 'R-T', 0.48, 1500), row('B', 'R-T', 0.56, 1500)], maps, ['8-bit', 'r-t']);
  assert.equal(few.a['8-bit'], 1.5);
  assert.deepEqual(mapScores([row('A', '8-BIT', 7), row('B', '8-BIT', 0.5, 'x')], maps, ['8-bit']), {});
});
test('mode scores mix two sets of games, and a brawler few people pick starts low', () => {
  const maps = { a: 'heist', b: 'bounty' }, row = (map, brawler, winRate, picks) => ({ map, brawler, winRate, picks });
  const s = modeScores([row('A', 'COLT', 0.5, 1e6), row('A', 'BO', 0.56, 1e5), row('A', 'ASH', 0.56, 200)], maps, ['colt', 'bo', 'ash', 'emz'], { heist: { colt: { wr: 50, games: 1e6 }, bo: { wr: 54, games: 1e5 } } });
  assert.deepEqual(Object.keys(s), ['heist']); assert.deepEqual(Object.keys(s.heist), ['ash', 'bo', 'colt']);
  assert.ok(s.heist.bo > 3.5 && s.heist.bo < 5, `between what the two sites say: ${s.heist.bo}`);
  assert.ok(s.heist.ash < 0, 'the same win rate over 200 picks is not enough'); assert.ok(startFrom(0.05) < startFrom(0.5) && startFrom(3) === 0);
});
test('impossible or missing map and rank scores are never published', () => {
  const here = { since: good.built, maps: { 'safe-zone': { colt: 2 } } };
  assert.equal(found((d) => { d.here = here; d.rankModes = { masters: { heist: { colt: -1 } } }; }), '');
  assert.match(found((d) => { d.here = { ...here, maps: { 'safe-zone': { colt: 200 } } }; }), /map score is impossible/);
  assert.match(found((d) => { d.here = { ...here, since: '2026-01-01' }; }), /old games/);
  assert.match(found((d) => { d.rankModes = { masters: { heist: { colt: NaN } } }; }), /masters score/);
  assert.match(found(() => {}, { ...good, here }), /map scores are missing/);
});
test('a tier list only counts if it says which days it covers, and they are recent', () => {
  const now = Date.parse('2026-12-31T20:00:00Z'), since = (name, html, at = now) => SITES.find((s) => s.name === name).since(html, at);
  assert.equal(since('BrawlZone', 'across 61,993 decided Ranked battles over the last 7d. Mr. P'), '2026-12-24');
  assert.equal(since('BrawlLab', '568,205 matches on 24 maps from the last 20 days, played'), '2026-12-11');
  assert.equal(since('DraftMeta', '<span class="dm-tlb-chip">2 Dec – 31 Dec<!-- --> · 75,887,417 battles</span>'), '2026-12-02');
  assert.equal(since('DraftMeta', '<span class="dm-tlb-chip">12 Nov – 31 Dec</span>'), '2026-11-12');
  assert.equal(since('DraftMeta', '<span class="dm-tlb-chip">17 Dec – 15 Jan</span>', Date.parse('2027-01-15T12:00:00Z')), '2026-12-17');
  for (const s of SITES) assert.equal(s.since('<p>no dates here</p>', now), null, s.name);
  assert.ok(recent('2026-12-02', now));
  assert.ok(!recent('2026-11-19', now), 'November games are out');
  assert.ok(!recent(null, now));
});
test('an update is due when the maps change, a season starts or a week has passed', () => {
  const stats = { built: '2027-01-14', season: { ends: '2027-01-21' }, maps: { a: {}, b: {} } }, pool = (ends, ...m) => ({ ends, maps: Object.fromEntries(m.map((x) => [x, 'heist'])) });
  const on = (d) => Date.parse(`${d}T12:00:00Z`);
  assert.equal(why(stats, pool('2027-01-21', 'a', 'b'), on('2027-01-18')), null);
  assert.equal(why(stats, pool('2027-01-21', 'a', 'b'), on('2027-01-18'), true), 'you asked for it');
  assert.match(why(stats, pool('2027-02-18', 'a', 'c'), on('2027-01-18')), /new: c, gone: b/);
  assert.match(why(stats, pool('2027-01-21', 'a', 'b'), on('2027-01-21')), /7 days old/);
  const fresh = { ...stats, built: '2027-01-20' };
  assert.equal(why(fresh, pool('2027-02-18', 'a', 'b'), on('2027-01-21')), 'a new season started');
  assert.equal(why(fresh, pool('2027-01-21', 'a', 'b'), on('2027-01-21')), null, 'the page has not moved on yet');
  assert.equal(why(fresh, pool(null, 'a', 'b'), on('2027-01-21')), null);
  assert.equal(late(stats, on('2027-01-22')), null, 'a day to catch up');
  assert.match(late(stats, on('2027-01-23')), /season ended/);
  assert.match(late({ ...stats, season: null }, on('2027-01-25')), /11 days old/);
});
test('the daily job survives odd folder names', () => {
  const p = agent({ label: 'x', node: '/n & n/node', copy: '/a <b>/site', log: '/l', env: { K: '"&"' } });
  assert.ok(p.includes('<string>/n &amp; n/node</string>') && p.includes('/a &lt;b&gt;/site/scripts/auto.mjs') && p.includes('<key>K</key><string>"&amp;"</string>'));
});
