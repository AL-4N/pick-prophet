// Does the site need an update? Loads one page a day. The full update runs if the map pool changed, a new season started or the stats are a week old.
// Answers with its exit code: 0 for yes, 3 for no, anything else went wrong.
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { readPool } from './pages.mjs';

const DAY = 864e5, at = (d) => Date.parse(`${d}T00:00:00Z`);
export const age = (stats, now = Date.now()) => Math.floor((now - at(stats.built)) / DAY);
export function why(stats, pool, now = Date.now(), force = false) {
  const here = Object.keys(pool.maps), added = here.filter((m) => !stats.maps[m]), gone = Object.keys(stats.maps).filter((m) => !here.includes(m)), days = age(stats, now);
  if (added.length || gone.length) return `the maps changed (new: ${added.join(', ') || 'none'}, gone: ${gone.join(', ') || 'none'})`;
  if (stats.season?.ends && pool.ends > stats.season.ends && now > at(stats.season.ends)) return 'a new season started';
  if (days >= 7) return `the stats are ${days} days old`;
  return force ? 'you asked for it' : null;
}
// Only reads our own file, for the check that runs on GitHub. Gives the daily update a few days to catch up first.
export function late(stats, now = Date.now()) {
  const days = age(stats, now), ends = stats.season?.ends;
  if (ends && now > at(ends) + 2 * DAY) return `The season ended on ${ends}, and the site still has the old maps.`;
  return days > 10 ? `The stats are ${days} days old. They should never be much older than a week.` : null;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const stats = JSON.parse(readFileSync(new URL('../data/stats.json', import.meta.url), 'utf8'));
  if (process.argv.includes('--late')) {
    const problem = late(stats);
    console.log(problem ? `${problem} Is the computer that runs the update on? "npm run auto" there shows what happened.` : `All good: the stats are from ${stats.built}.`);
    process.exit(problem ? 1 : 0);
  }
  const res = await fetch(`${process.env.PP_SOURCE ?? 'https://brawlzone.net'}/ranked`, { headers: { 'user-agent': 'personal-draft-helper/0.1' }, signal: AbortSignal.timeout(30e3) });
  if (!res.ok) throw new Error(`The Ranked page answered HTTP ${res.status}`);
  const pool = readPool(await res.text());
  if (Object.keys(pool.maps).length < 12) throw new Error('The Ranked page does not list its maps the way it used to');
  const reason = why(stats, pool, Date.now(), process.env.FORCE === 'true');
  console.log(reason ? `Updating because ${reason}.` : `Nothing to do: same ${Object.keys(pool.maps).length} maps, and the stats are ${age(stats)} days old.`);
  process.exitCode = reason ? 0 : 3;
}
