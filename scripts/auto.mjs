// The daily update. Runs on your own computer, because BrawlZone doesn't answer GitHub's servers.
// It works in its own copy of the project, made by "npm run auto:on", so it never touches files you're editing.
// Nothing is published unless every check and test passes.
import { spawnSync } from 'node:child_process';
import { readFileSync, readdirSync, realpathSync, rmSync, statSync, truncateSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = realpathSync(join(dirname(fileURLToPath(import.meta.url)), '..')), home = dirname(root), note = join(home, 'auto.json');
let saved;
try { saved = JSON.parse(readFileSync(note, 'utf8')); } catch { /* not the job's own copy */ }
// The job throws away unsaved changes in its copy, so it must never run anywhere else.
if (saved?.copy !== root) { console.error('This only runs in the copy that "npm run auto:on" makes.'); process.exit(1); }

const env = { ...process.env, PATH: `${dirname(process.execPath)}:/usr/bin:/bin:/usr/sbin:/sbin`, GIT_TERMINAL_PROMPT: '0' };
const run = (cmd, ...args) => spawnSync(cmd, args, { cwd: root, env, stdio: 'inherit', timeout: 60 * 60e3 }).status;
const must = (what, cmd, ...args) => { if (run(cmd, ...args) !== 0) throw new Error(what); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function tell(text) { // a normal Mac notification. The text goes in as an argument, never as script.
  if (process.platform === 'darwin' && !process.env.PP_QUIET) spawnSync('/usr/bin/osascript', ['-e', 'on run a', '-e', 'display notification (item 1 of a) with title "Pick Prophet"', '-e', 'end run', text]);
}
function finish(result, text) {
  writeFileSync(note, JSON.stringify({ ...saved, last: { at: new Date().toISOString(), result, text } }, null, 2));
  console.log(`${result}: ${text}`);
}

const log = join(home, 'log.txt');
try { if (statSync(log).size > 1e6) truncateSync(log); } catch { /* no log yet */ }
console.log(`\n== ${new Date().toString()}`);
try {
  let online = false;
  for (const wait of [20e3, 60e3, 120e3, 0]) { // the Mac may have just woken up, so give the Wi-Fi a moment
    if ((online = run('git', 'fetch', '-q', 'origin', 'main') === 0) || !wait) break;
    await sleep(process.env.PP_QUIET ? 0 : wait);
  }
  if (!online) { finish('offline', 'could not reach GitHub, so it tries again tomorrow'); process.exit(0); }
  must('could not load the newest version', 'git', 'reset', '-q', '--hard', 'origin/main');
  must('could not tidy up after the last try', 'git', 'clean', '-fdq');
  const due = run(process.execPath, 'scripts/due.mjs');
  if (due === 3) { finish('ok', 'nothing to update'); process.exit(0); }
  if (due !== 0) throw new Error('could not read the Ranked page');

  // Old pages go first, so a page that fails to load can't be mistaken for a new one.
  const raw = join(root, 'data/raw');
  try { for (const f of readdirSync(raw)) if (f.endsWith('.html')) rmSync(join(raw, f)); } catch { /* first time */ }
  must('the new data did not pass its checks', 'npm', 'run', '-s', 'refresh');
  must('a test failed with the new data', 'npm', 'test', '-s');
  must('the site could not be built', 'npm', 'run', '-s', 'build');
  must('could not save the changes', 'git', 'add', 'data/stats.json', 'data/model.json', 'web/img');
  if (run('git', 'diff', '--cached', '--quiet') === 0) { finish('ok', 'the data was already up to date'); process.exit(0); }
  must('could not save the changes', 'git', '-c', 'user.name=Pick Prophet updater', '-c', 'user.email=updater@pick-prophet.invalid', '-c', 'commit.gpgsign=false', 'commit', '-q', '-m', 'Update maps and stats');
  if (run('git', 'push', '-q', 'origin', 'HEAD:main') !== 0) { // something else was pushed in the meantime, so go on top of it
    must('could not reach GitHub to publish', 'git', 'fetch', '-q', 'origin', 'main');
    must('the update clashes with a newer change', 'git', '-c', 'user.name=Pick Prophet updater', '-c', 'user.email=updater@pick-prophet.invalid', '-c', 'commit.gpgsign=false', 'rebase', '-q', 'origin/main');
    must('GitHub did not accept the update', 'git', 'push', '-q', 'origin', 'HEAD:main');
  }
  finish('updated', 'new maps and stats are on their way to the site');
  tell('Updated the maps and stats.');
} catch (e) {
  run('git', 'rebase', '--abort');
  finish('failed', `${e.message}. The site stays as it was, and it tries again tomorrow`);
  tell(`The update failed: ${e.message}. The site stays as it was.`);
  process.exitCode = 1;
}
