import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readPool, readIndex, thirdThursday } from '../scripts/pages.mjs';
import { problems } from '../scripts/check-data.mjs';
import { SITES, match, usable, average } from '../scripts/tierlists.mjs';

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
  assert.deepEqual(read('BrawlMetrics', '<div class="tb-row tb-row-splus"><span class="tb-lab-code">S+</span><a class="tb-cell" href="/brawlers/mr-p"></a></div><div class="tb-row tb-row-a"><span class="tb-lab-code">A</span><a class="tb-cell" href="/brawlers/chuck"></a></div>'), want);
  assert.deepEqual(read('tierlist.gg', '<p>S A B C D</p> <b>Mr. P</b> 58.4% , 1st of 109 Tier S Wins. Follow <b>Chuck</b> 56% , 3rd of 109 Tier A <b>Larry &amp; Lawrie</b> 50.1% , 9th of 109 Tier C'), { ...want, 'larry-lawrie': 2 });
  const slugs = Array.from({ length: 100 }, (_, i) => `b${i}`), list = Object.fromEntries(slugs.map((s, i) => [s, 1 + (i % 5)]));
  assert.ok(usable(list, slugs));
  assert.ok(!usable(Object.fromEntries(slugs.slice(0, 40).map((s, i) => [s, 1 + (i % 5)])), slugs));
  assert.ok(!usable(Object.fromEntries(slugs.map((s) => [s, 5])), slugs));
  assert.deepEqual(average([{ a: 5, b: 1 }, { a: 4 }, { a: 4, c: 3 }], ['a', 'b', 'c']), { a: 4.33 });
});
