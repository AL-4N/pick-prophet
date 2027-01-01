// Is the new data good enough to publish? Compares it with the last published version and stops the update if something looks wrong.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const between = (x, lo, hi) => Number.isFinite(x) && x >= lo && x <= hi;
const slug = (s) => /^[a-z0-9]+(-[a-z0-9]+)*$/.test(s);
const pairs = (d) => Object.values(d.brawlers).reduce((n, b) => n + Object.keys(b.strong).length + Object.keys(b.weak).length, 0);

export function problems(next, model, last = null) {
  const bad = [], need = (ok, text) => { if (!ok) bad.push(text); };
  const maps = Object.entries(next.maps), all = Object.entries(next.overall);

  need(between(maps.length, 12, 48), `${maps.length} maps in the pool`);
  need(!next.season.maps || next.season.maps === maps.length, `the page says ${next.season.maps} maps, but ${maps.length} were read`);
  need(next.season.ends === null || /^\d{4}-\d\d-\d\d$/.test(next.season.ends), `season end "${next.season.ends}"`);
  for (const mode of new Set(maps.map(([, m]) => m.mode))) {
    need(maps.filter(([, m]) => m.mode === mode).length >= 2, `${mode} has only one map`);
    need(Object.keys(next.modes[mode] ?? {}).length >= 30, `${mode} has stats for only ${Object.keys(next.modes[mode] ?? {}).length} brawlers`);
  }
  for (const [m, x] of maps) {
    need(slug(m) && slug(x.mode), `map name "${m}"`);
    need(Object.values(x.top).every((b) => between(b.wr, 20, 90) && between(b.games, 1, 1e9)), `${m} has an impossible win rate`);
    need(x.trios.every((t) => between(t.wr, 0, 100) && t.team.length === 3) && x.duels.every((d) => between(d.d, -100, 100)), `${m} has an impossible trio or matchup`);
  }

  need(all.length >= 90, `only ${all.length} brawlers have Ranked stats`);
  for (const [name, list] of [['overall', next.overall], ...Object.entries(next.modes), ...Object.entries(next.ranks)])
    for (const [b, x] of Object.entries(list)) if (!slug(b) || !between(x.wr, 20, 80) || !between(x.pick, 0, 100) || !between(x.ban, 0, 100) || !between(x.games, 1, 1e9)) bad.push(`${name}: ${b} has an impossible number`);
  need(Object.keys(next.ranks).length === 4 && Object.values(next.ranks).every((r) => Object.keys(r).length >= 30), 'a rank list is missing or short');
  need(all.reduce((s, [, x]) => s + x.games, 0) >= 200000, 'too few games to trust yet');
  need(between(model.accuracy, 0.65, 1), `estimates pick the right winner only ${(100 * model.accuracy).toFixed(0)}% of the time`);
  need(Object.values(model.table).every((r) => Object.values(r).every((d) => between(d, -60, 60))), 'an estimated matchup is impossible');

  if (next.lists) need(Object.keys(next.lists.points).length >= 80 && Object.values(next.lists.points).every((p) => between(p, 1, 5)) && next.lists.from.length >= 3, 'the averaged tier list is incomplete');
  if (next.lists?.ranks) need(Object.keys(next.ranks).every((r) => Object.keys(next.lists.ranks[r] ?? {}).length >= 80 && Object.values(next.lists.ranks[r]).every((p) => between(p, 1, 5))), 'the tier list for a rank is incomplete');
  if (next.lists) need((Date.parse(next.lists.at) - Date.parse(next.lists.since)) / 864e5 <= 33, 'the averaged tier list uses old games');

  const sane = (x, most) => Object.values(x).every((d) => between(d, -most, most));
  if (next.here) {
    need(Object.values(next.here.maps).every((x) => sane(x, 20)), 'a map score is impossible');
    need(Object.values(next.here.modes ?? {}).every((x) => sane(x, 25)), 'a mode score is impossible');
    need((Date.parse(next.built) - Date.parse(next.here.since)) / 864e5 <= 45, 'the map scores use old games');
  }
  for (const [r, modes] of Object.entries(next.rankModes ?? {})) need(next.ranks[r] && Object.values(modes).every((x) => sane(x, 15)), `a ${r} score for a mode is impossible`);

  for (const [b, x] of Object.entries(next.builds ?? {})) need(slug(b) && [x.sp, x.gadget, x.gears].every((l) => l.length && l.every((y) => typeof y.name === 'string' && y.name.length < 40 && between(y.share, 0, 100))), `the build for ${b} is impossible`);
  if (next.counters) need((Date.parse(next.built) - Date.parse(next.counters.since)) / 864e5 <= 33, 'the counters use old games, or do not say which days they cover');
  need(Object.values(next.brawlers).every((b) => Object.values(b.strong).every((x) => between(x.d, 0, 60) && between(x.games, 1, 1e9)) && Object.values(b.weak).every((x) => between(x.d, -60, 0) && between(x.games, 1, 1e9))), 'a counter has an impossible number');

  if (last) {
    need(!last.counters || next.counters, 'the counter dates are missing');
    need(!last.lists || next.lists, 'the averaged tier list is missing');
    need(!last.here || next.here, 'the map scores are missing');
    need(!last.builds || Object.keys(next.builds ?? {}).length >= 0.9 * Object.keys(last.builds).length, 'builds are missing');
    const gone = Object.keys(last.overall).filter((b) => !next.overall[b]);
    need(gone.length <= 3, `${gone.length} brawlers disappeared: ${gone.slice(0, 8).join(', ')}`);
    need(pairs(next) >= 0.7 * pairs(last), `${pairs(next)} matchup numbers, down from ${pairs(last)}`);
    const count = (d, b) => Object.keys(d.brawlers[b]?.strong ?? {}).length + Object.keys(d.brawlers[b]?.weak ?? {}).length;
    const empty = Object.keys(last.overall).filter((b) => next.overall[b] && count(last, b) && !count(next, b));
    need(empty.length <= 3, `${empty.length} brawlers lost all their matchups: ${empty.slice(0, 8).join(', ')}`);
    const moved = all.filter(([b, x]) => x.games > 1500 && last.overall[b]?.games > 1500).map(([b, x]) => Math.abs(x.wr - last.overall[b].wr));
    const average = moved.reduce((s, x) => s + x, 0) / Math.max(1, moved.length);
    need(moved.length >= 40 && average <= 4, `win rates moved ${average.toFixed(1)} points on average across ${moved.length} brawlers`);
    need(next.built >= last.built, `older than what's published (${next.built}, ${last.built})`);
    // A map that kept its place should keep its stats. New ones may start empty.
    for (const [m, x] of maps) if (last.maps[m]) need(Object.keys(x.top).length >= 0.5 * Object.keys(last.maps[m].top).length, `${m} lost most of its stats`);
  }
  return bad;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const root = new URL('../', import.meta.url), read = (f) => JSON.parse(readFileSync(new URL(f, root), 'utf8'));
  let last = null;
  try { last = JSON.parse(execFileSync('git', ['show', 'HEAD:data/stats.json'], { cwd: root, encoding: 'utf8', maxBuffer: 2e7, stdio: ['ignore', 'pipe', 'ignore'] })); } catch { console.log('No published version to compare with'); }
  const next = read('data/stats.json'), bad = problems(next, read('data/model.json'), last);
  if (bad.length) { console.error(`NOT PUBLISHING, ${bad.length} problem${bad.length > 1 ? 's' : ''}:\n- ${bad.slice(0, 20).join('\n- ')}`); process.exit(1); }
  const added = last ? Object.keys(next.maps).filter((m) => !last.maps[m]) : [], removed = last ? Object.keys(last.maps).filter((m) => !next.maps[m]) : [];
  console.log(`Data looks right. Maps added: ${added.join(', ') || 'none'}. Maps removed: ${removed.join(', ') || 'none'}.`);
}
