import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stats, pretty } from '../src/data.mjs';
import { ORDER, suggest, suggestBans, rankAll } from '../src/engine.mjs';
import { flip, review } from '../src/coach.mjs';
import { explainPick, explainLead, explainGap, explainBan, explainChoice, theirReasons } from '../src/explain.mjs';
import { helpTexts } from '../src/help.mjs';
import { CLEAR } from '../web/history.mjs';

const maps = Object.keys(stats.maps);
const clean = (t, where) => { assert.ok(t && !/undefined|NaN|null|\[object/.test(t), `${where}: ${t}`); assert.match(t, /[.!]$/, `${where}: ${t}`); };
const sum = (parts) => parts.reduce((s, p) => s + p.value, 0);
const states = maps.flatMap((map, i) => [0, 2, 3, 4, 5].map((n) => {
  const s = { map, side: ORDER[n] === 'F' ? 'first' : 'second', seat: null, bans: ['edgar'], allies: [], enemies: [], rank: i % 2 ? 'masters' : null, owned: null, me: { bea: { value: 1.5, notes: [{ weight: 1, text: 'Warning: yours has no gadget' }] }, bo: { value: 0, notes: [] } } };
  const names = ['nori', 'colt', 'tick', 'jessie', 'poco'];
  for (let k = 0; k < n; k++) ((ORDER[k] === 'F') === (s.side === 'first') ? s.allies : s.enemies).push(names[(k + i) % 5]);
  return s;
}));

test('the explanation always adds up to the score, in full sentences', () => {
  for (const s of states) {
    const ranked = rankAll(s);
    for (const p of [...ranked.slice(0, 8), ...ranked.slice(-4)]) {
      const parts = explainPick(p, s);
      assert.ok(Math.abs(sum(parts) - p.total) < 1e-9, `${s.map} ${p.slug}`);
      assert.ok(parts.every((x) => x.lines.every((l) => !l.startsWith('Warning'))));
      for (const x of parts) { assert.ok(x.lines.length, `${p.slug} ${x.name}`); x.lines.forEach((l) => clean(l, `${s.map} ${p.slug} ${x.name}`)); }
    }
    clean(explainLead(ranked[0], ranked[1]), s.map);
    clean(explainGap(ranked[0], ranked[1]), s.map);
    assert.equal(explainGap(ranked[0], ranked[9]), explainGap(ranked[9], ranked[0]));
  }
  assert.equal(explainLead({}, undefined), null);
});
test('ban explanations add up and name real answers', () => {
  for (const s of states.filter((x) => !x.allies.length)) for (const b of suggestBans(s)) {
    const parts = explainBan(b, s);
    assert.ok(Math.abs(sum(parts) - b.value) < 1e-9);
    parts.forEach((x) => x.lines.forEach((l) => clean(l, `${s.map} ${b.slug}`)));
    assert.ok(b.threats.every((t) => !s.bans.includes(t.slug) && parts[2].lines[0].includes(pretty(t.slug))));
  }
});
test("their reasons are told from your side", () => {
  for (const s of states.filter((x) => x.allies.length + x.enemies.length < 5)) for (const p of suggest({ ...flip(s), allies: s.enemies.slice(0, 2) }, 6).picks) for (const r of theirReasons(p)) {
    assert.doesNotMatch(r, /your team|they can still answer|^Warning|^Risk|you're not practised/i, r);
    assert.match(r, /^[^a-z]/, r);
  }
});
test('every help text is there', () => { for (const [title, lines] of Object.values(helpTexts({ CLEAR }))) { assert.ok(title); lines.forEach((l) => clean(l, title)); } });

test('a pick review says what was good and bad, and never mixes the two up', () => {
  const full = { map: 'safe-zone', side: 'first', seat: null, bans: ['edgar'], allies: ['poco', 'bea', 'bo'], enemies: ['nori', 'colt', 'tick'], rank: null, owned: null, me: null };
  for (const map of maps) for (const x of review({ ...full, map })) {
    const { good, bad } = explainChoice(x.pick, x.top[0], map, x.later);
    [...good, ...bad].forEach((l) => clean(l, `${map} ${x.slug}`));
    assert.ok(x.place === 1 || bad.some((l) => l.startsWith(pretty(x.best))), 'says what the best pick had over it');
    assert.ok(good.every((l) => !/\(−/.test(l)), good.join(' '));
    assert.deepEqual(x.top.map((p) => p.total), x.top.map((p) => p.total).sort((a, b) => b - a));
    assert.ok(x.of > 80 && x.top.length === 5 && x.place <= x.of);
  }
  assert.deepEqual(review(full).map((x) => x.later), [['nori', 'colt', 'tick'], ['tick'], ['tick']]);
  for (const s of states) for (const p of rankAll(s).slice(0, 3)) { const r = explainChoice(p, p, s.map); [...r.good, ...r.bad].forEach((l) => clean(l, s.map)); assert.ok(r.good.length, `${s.map} ${p.slug}`); }
  const me = rankAll(states[0]).find((p) => p.slug === 'bea');
  assert.ok(explainChoice(me, me, states[0].map).bad.includes('Yours has no gadget.'));
});
