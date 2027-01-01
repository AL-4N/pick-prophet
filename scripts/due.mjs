// Does the site need an update? Loads one page a day. The full update runs if the map pool changed or the stats are a week old.
import { appendFileSync, readFileSync } from 'node:fs';
import { readPool } from './pages.mjs';

const stats = JSON.parse(readFileSync(new URL('../data/stats.json', import.meta.url), 'utf8'));
const res = await fetch(`${process.env.PP_SOURCE ?? 'https://brawlzone.net'}/ranked`, { headers: { 'user-agent': 'personal-draft-helper/0.1' }, signal: AbortSignal.timeout(30e3) });
if (!res.ok) throw new Error(`The Ranked page answered HTTP ${res.status}`);
const now = Object.keys(readPool(await res.text()).maps);
if (now.length < 12) throw new Error('The Ranked page does not list its maps the way it used to');

const added = now.filter((m) => !stats.maps[m]), removed = Object.keys(stats.maps).filter((m) => !now.includes(m));
const days = Math.floor((Date.now() - Date.parse(`${stats.built}T00:00:00Z`)) / 864e5);
const why = added.length || removed.length ? `the maps changed (new: ${added.join(', ') || 'none'}, gone: ${removed.join(', ') || 'none'})`
  : days >= 7 ? `the stats are ${days} days old` : process.env.FORCE === 'true' ? 'you asked for it' : null;
console.log(why ? `Updating because ${why}.` : `Nothing to do: same ${now.length} maps, and the stats are ${days} day${days === 1 ? '' : 's'} old.`);
if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `due=${Boolean(why)}\n`);
