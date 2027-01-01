import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bestFor, blend, bestPair, STRANGER } from '../src/crew.mjs';
import { suggest, rankAll, turn } from '../src/engine.mjs';
import { review, hindsight, lessons, FITS } from '../src/coach.mjs';
import { explainPick, playerOf } from '../src/explain.mjs';
import { buildFor } from '../src/builds.mjs';
import { readBuild } from '../scripts/pages.mjs';
import { brawlers, stats } from '../src/data.mjs';

const good = (value) => ({ value, notes: [{ weight: 2, text: 'One of them' }], practised: true });
const me = { id: 'me', who: null, owned: new Set(['bea', 'colt', 'bo']), me: { bea: good(3), colt: good(-4), bo: good(0) } };
const kai = { id: 'K', who: 'Kai', owned: new Set(['bea', 'nori', 'colt']), me: { bea: good(-3), nori: good(2), colt: good(4) } };
const base = { map: 'safe-zone', side: 'second', seat: null, bans: [], allies: [], enemies: ['8-bit'], rank: null };

test('a team only gets brawlers somebody on it can play, each for whoever plays it best', () => {
  const t = blend([me, kai], brawlers);
  assert.deepEqual([...t.owned].sort(), ['bea', 'bo', 'colt', 'nori']);
  assert.deepEqual([t.me.bea.by, t.me.colt.by, t.me.nori.by, t.me.emz], ['me', 'K', 'K', undefined]);
  assert.equal(bestFor('emz', [me, kai]), null);
  const list = rankAll({ ...base, ...t });
  assert.equal(list.length, 4);
  const colt = list.find((p) => p.slug === 'colt');
  assert.equal(colt.parts.you, 4);
  assert.equal(playerOf(colt, base), 'Kai');
  assert.ok(explainPick(colt, { ...base, ...t }).some((x) => x.name === 'Kai' && x.value === 4));
});
test('someone whose account is unknown can play anyone, and adds no points', () => {
  const t = blend([STRANGER], brawlers);
  assert.equal(t.owned, null);
  const p = rankAll({ ...base, ...t })[0], plain = rankAll(base)[0];
  assert.deepEqual([p.slug, p.total], [plain.slug, plain.total]);
  assert.ok(!explainPick(p, { ...base, ...t }).some((x) => /team-mate$/.test(x.name)), 'no empty "your team-mate" line');
});
test('two picks in a row go to two different people', () => {
  const s = { ...base, ...blend([me, kai], brawlers) }, pair = bestPair(s, [me, kai], [me, kai]);
  assert.equal(turn(s).streak, 2);
  assert.notEqual(pair.by[0].id, pair.by[1].id);
  pair.picks.forEach((b, i) => assert.ok(pair.by[i].owned.has(b)));
  const solo = { ...me, owned: new Set(['bea', 'bo']) }, one = { ...kai, owned: new Set(['nori']) };
  assert.ok(bestPair(s, [solo], [one]).picks.includes('nori'));
  assert.equal(bestPair(s, [me], [me]), null, 'one person cannot take both');
  assert.equal(bestPair({ ...s, allies: ['bo'] }, [me], [kai]), null, 'only when there are two in a row');
  assert.ok(suggest(s).picks.length);
});
test('a finished team draft is reviewed with the brawlers of whoever made each pick', () => {
  const who = [me, kai, STRANGER], s = { ...base, allies: ['bea', 'nori', 'emz'], enemies: ['8-bit', 'ash', 'bull'], each: (k) => blend([who[k]], brawlers) };
  const r = review(s);
  assert.deepEqual(r.map((x) => x.of), [3, 2, r[2].of]); // nori can't be Kai's again, bea is gone
  assert.ok(r[2].of > 90);
  assert.equal(r[1].pick.parts.you, 2);
});

const game = { at: 1, map: 'safe-zone', allies: ['bo', 'bea', 'emz'], enemies: ['8-bit', 'ash', 'bull'], me: 'bea', won: 2, lost: 1, result: 'won' };
test('a played game compares your pick with your other brawlers into the same teams', () => {
  const all = hindsight(game), best = all.top[0].slug;
  assert.ok(all.of > 95 && all.place >= 1 && all.top.length === 5);
  assert.ok(!all.top.some((p) => ['bo', 'emz', '8-bit', 'ash', 'bull'].includes(p.slug)));
  assert.ok(all.pick.danger.threats.length === 0, 'nobody is left to pick');
  const first = hindsight({ ...game, me: best, allies: ['bo', best, 'emz'] });
  assert.deepEqual([first.place, first.gap, first.word], [1, 0, 'Great']);
  const mine = hindsight(game, { owned: new Set(['colt', 'nori']) });
  assert.equal(mine.of, 3, 'your two brawlers and the one you played');
  assert.ok(hindsight(game, { owned: new Set(['bo']) }).of > 90, 'with none left it compares with everyone');
  assert.equal(FITS.at(-1)[1], 1);
});
test('lessons need a pattern, not one game', () => {
  const view = (word, ...top) => ({ word, top: top.map((slug) => ({ slug })) });
  const l = lessons([{ game, view: view('Good', 'nori', 'bea') }, { game: { ...game, result: 'lost' }, view: view('Poor', 'nori', 'colt') }, { game: { ...game, result: 'lost' }, view: view('Okay', 'emz') }]);
  assert.deepEqual([l.fit, l.rest], [{ won: 1, played: 1 }, { won: 0, played: 2 }]);
  assert.deepEqual(l.often, [{ slug: 'nori', times: 2 }]);
  assert.deepEqual(lessons([]).often, []);
});

const page = (sp) => `<p>x</p><h3>Star power bought first</h3>${sp}<h3>Gadget bought first</h3><p>rattled hive Most picked 64.0% win rate 52.4% of first buyers · 1,292 players</p><h3>Gears owners buy</h3><p>shield 58.3% of owners 38.5% of picks</p><p>gadget cooldown 10.1% of owners 6.6% of picks</p><p>Measured across 47,338 tracked players</p>`;
test('builds are read from the page, and a page without one gives nothing', () => {
  const b = readBuild(page('<p>honeycomb 63.5% win rate 43.2% of first buyers · 1,180 players</p><p>insta beaload Most picked 61.4% win rate 56.8% of first buyers · 1,550 players</p>'));
  assert.deepEqual(b.sp[0], { name: 'Insta Beaload', share: 57, wr: 61.4, players: 1550 });
  assert.deepEqual(b.gears[1], { name: 'Gadget Cooldown', share: 10 });
  assert.equal(readBuild(page('')), null);
  assert.equal(readBuild('<p>nothing</p>'), null);
});
test('a build says what your account is missing, and keeps quiet when it cannot tell', () => {
  const b = buildFor('bea');
  assert.deepEqual([b.sp.name, b.gadget.name, b.gears.length, b.missing], [stats.builds.bea.sp[0].name, stats.builds.bea.gadget[0].name, 2, []]);
  const parts = { sp: ['honeycomb'], gadget: ['rattledhive', 'honeymolasses'], gears: ['shield'] };
  assert.deepEqual(buildFor('bea', { parts }).missing, ['Insta Beaload', 'Damage']);
  assert.deepEqual(buildFor('bea', { parts: { ...parts, sp: ['renamed'], gears: null } }).missing, []);
  assert.deepEqual(buildFor('bea', { power: 11 }).missing, []);
  assert.equal(buildFor('ash'), null);
});
