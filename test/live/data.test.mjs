// Runs on the real data the site ships with, so it checks every automatic update before it goes out.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { stats, traits, mapTraits, mapInfo, pastMaps, brawlers, pretty } from '../../src/data.mjs';
import { matchup } from '../../src/matchups.mjs';
import { suggest, suggestBans, scorePick, rankAll, compare, turn, strength } from '../../src/engine.mjs';
import { tiers, project, bestMaps, bestTrios } from '../../src/coach.mjs';
import { explainPick, explainBan } from '../../src/explain.mjs';

const state = (o = {}) => ({ map: Object.keys(stats.maps)[0], side: 'first', seat: null, bans: [], allies: [], enemies: [], rank: null, owned: null, me: null, ...o });
const sum = (list) => list.reduce((a, b) => a + b, 0);

test('every map and brawler is rated, named and has its mode', () => {
  for (const m of [...Object.keys(stats.maps), ...pastMaps]) {
    assert.ok(mapTraits[m] && pretty(m) && mapInfo(m).mode, m);
    for (const k of ['open', 'wall', 'bush']) assert.ok(Number.isFinite(mapTraits[m][k]), `${m} ${k}`);
  }
  for (const m of Object.keys(stats.maps)) assert.ok(stats.modes[mapInfo(m).mode], m);
  for (const b of new Set([...Object.keys(stats.overall), ...brawlers])) assert.ok(traits[b] && Number.isFinite(traits[b].range), `no ratings for ${b}`);
});
test('matchups mirror each other', () => {
  for (const a of brawlers) for (const b of brawlers) if (a < b) assert.ok(Math.abs(matchup(a, b).d + matchup(b, a).d) < 1e-9, `${a}/${b}`);
});
test('a full draft works on every map, with reasons that add up', () => {
  for (const map of [...Object.keys(stats.maps), ...pastMaps]) for (const side of ['first', 'second']) {
    const s = state({ map, side });
    const bans = suggestBans(s);
    assert.equal(bans.length, 6, map);
    for (const b of bans) for (const part of explainBan(b, s)) assert.ok(Number.isFinite(part.value), `${map} ${b.slug}`);
    for (let t; !(t = turn(s)).done;) {
      if (t.mine) for (const p of suggest(s).picks) {
        assert.ok(Number.isFinite(p.total) && p.reasons.length, `${map} ${p.slug}`);
        assert.ok(Math.abs(sum(explainPick(p, s).map((x) => x.value)) - p.total) < 1e-6, `${map} ${p.slug}`);
      }
      (t.mine ? s.allies : s.enemies).push(rankAll({ ...s, allies: t.mine ? s.allies : s.enemies, enemies: t.mine ? s.enemies : s.allies })[0].slug);
      assert.ok(Number.isFinite(project(s)), map);
    }
    assert.ok(Math.abs(compare(s).edge + compare({ ...s, allies: s.enemies, enemies: s.allies }).edge) < 1e-9, map);
  }
});
test('every brawler can be scored, and tier lists and info pages fill in', () => {
  for (const b of Object.keys(stats.overall)) { assert.ok(Number.isFinite(scorePick(b, state()).total), b); assert.ok(bestMaps(b).length, b); }
  for (const m of ['all', ...Object.values(stats.maps).map((x) => x.mode), ...Object.keys(stats.maps)]) { assert.ok(tiers(m, null).flatMap((t) => t.list).length >= 90, m); if (stats.maps[m]) assert.ok(Array.isArray(bestTrios(m))); }
});
test('nearly every brawler has a measured score on every map, and the texts use it', () => {
  for (const m of Object.keys(stats.maps)) {
    const x = stats.here?.maps[m]; if (!x) continue; // a brand new map starts without
    assert.ok(Object.keys(x).length >= 80, m);
    const low = Object.keys(x).filter((b) => !stats.maps[m].top[b] && stats.overall[b]).sort((a, b) => x[a] - x[b])[0], s = strength(low, m, null);
    for (const b of brawlers) for (const r of scorePick(b, { map: m, side: 'first', seat: null, bans: [], allies: [], enemies: [], rank: null, owned: null, me: null }).reasons)
      assert.ok(!/(weak|worse) .*\(\+/.test(r) && !/^(Strong|Better) .*\(−/.test(r), `${b} on ${m}: ${r}`);
    assert.equal(s.here, x[low]); assert.ok(s.raw <= s.modeEdge + s.here + 1e-9);
  }
});
test('each rank has its own tier list', () => {
  for (const rank of Object.keys(stats.ranks)) {
    const listed = stats.lists.ranks[rank], all = tiers('all', rank).flatMap((t) => t.list);
    assert.ok(Object.keys(listed).length >= 90, rank);
    for (const x of all) if (listed[x.slug]) assert.ok(x.value <= listed[x.slug] + 1e-9 && x.value >= Math.min(3, listed[x.slug]) - 1e-9, `${rank} ${x.slug}`); // only ever less, for a low play rate
  }
});
test('pictures are real, and nearly everything has one', () => {
  for (const [folder, list] of [['brawlers', brawlers], ['maps', Object.keys(stats.maps)]]) {
    const dir = new URL(`../../web/img/${folder}/`, import.meta.url);
    for (const f of readdirSync(dir)) { const img = readFileSync(new URL(f, dir)); assert.ok(img.subarray(1, 4).toString() === 'PNG' && img.length < 300_000, f); }
    const missing = list.filter((x) => !existsSync(new URL(`${x}.png`, dir)));
    if (missing.length) console.log(`no picture yet: ${missing.join(', ')}`);
    assert.ok(missing.length <= list.length / 3, `missing ${missing.join(', ')}`);
  }
});
