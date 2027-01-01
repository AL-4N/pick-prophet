// Turns the daily update on or off on this Mac, or shows how the last one went.
//   npm run auto        show the last result
//   npm run auto:on     make a separate copy of the project and run it every day
//   npm run auto:off    stop it. Your project, the site and the copy stay.
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, userInfo } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const xml = (s) => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
// Every day at 12:15. If the Mac is asleep then, macOS runs it when it wakes up. "caffeinate" keeps it from dozing off halfway.
export function agent({ label, node, copy, log, env = {} }) {
  const list = (a) => `<array>${a.map((x) => `<string>${xml(x)}</string>`).join('')}</array>`;
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>${xml(label)}</string>
  <key>ProgramArguments</key>${list(['/usr/bin/caffeinate', '-i', node, join(copy, 'scripts/auto.mjs')])}
  <key>WorkingDirectory</key><string>${xml(copy)}</string>
  <key>EnvironmentVariables</key><dict>${Object.entries(env).map(([k, v]) => `<key>${xml(k)}</key><string>${xml(v)}</string>`).join('')}</dict>
  <key>StartCalendarInterval</key><dict><key>Hour</key><integer>12</integer><key>Minute</key><integer>15</integer></dict>
  <key>StandardOutPath</key><string>${xml(log)}</string>
  <key>StandardErrorPath</key><string>${xml(log)}</string>
  <key>ProcessType</key><string>Background</string>
</dict></plist>
`;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  if (process.platform !== 'darwin') { console.error('This sets up a Mac. On another system, run "npm run refresh" and push.'); process.exit(1); }
  const test = process.env.PP_TEST_HOME; // tests use another folder and name
  const home = test ?? join(homedir(), 'Library/Application Support/Pick Prophet'), label = test ? 'pick-prophet.update.test' : 'pick-prophet.update';
  const plist = join(test ?? join(homedir(), 'Library/LaunchAgents'), `${label}.plist`), copy = join(home, 'site'), note = join(home, 'auto.json'), log = join(home, 'log.txt');
  const mine = `gui/${userInfo().uid}`, ctl = (...a) => spawnSync('/bin/launchctl', a, { encoding: 'utf8' }), on = () => ctl('print', `${mine}/${label}`).status === 0;
  const what = process.argv[2];
  if (what === 'on') {
    const from = execFileSync('git', ['remote', 'get-url', 'origin'], { cwd: new URL('..', import.meta.url), encoding: 'utf8' }).trim();
    mkdirSync(home, { recursive: true });
    if (!existsSync(join(copy, '.git'))) execFileSync('git', ['clone', '-q', '--branch', 'main', from, copy], { stdio: 'inherit' });
    if (!existsSync(join(copy, 'scripts/auto.mjs'))) { console.error('The version on GitHub has no daily update yet. Push this one first.'); process.exit(1); }
    writeFileSync(note, JSON.stringify({ copy: realpathSync(copy) }, null, 2));
    writeFileSync(plist, agent({ label, node: process.execPath, copy: realpathSync(copy), log, env: test ? { PP_QUIET: '1', PP_SOURCE: process.env.PP_SOURCE ?? '', FORCE: process.env.FORCE ?? '' } : {} }));
    if (on()) ctl('bootout', `${mine}/${label}`);
    const r = ctl('bootstrap', mine, plist);
    if (r.status !== 0) { console.error(`macOS did not accept it: ${r.stderr.trim()}`); process.exit(1); }
    console.log('On. It runs every day at 12:15, or when this Mac next wakes up.');
  } else if (what === 'off') {
    if (on()) ctl('bootout', `${mine}/${label}`);
    rmSync(plist, { force: true });
    console.log(`Off. Its copy of the project is still in ${home}`);
  } else if (what === 'now') {
    if (!on()) { console.error('It is off. Turn it on with "npm run auto:on".'); process.exit(1); }
    ctl('kickstart', `${mine}/${label}`); console.log('Started. "npm run auto" shows the result.');
  } else {
    let last; try { last = JSON.parse(readFileSync(note, 'utf8')).last; } catch { /* never turned on */ }
    console.log(`The daily update is ${on() ? 'on' : 'off'}.`);
    console.log(last ? `Last run: ${new Date(last.at).toLocaleString()}, ${last.result}, ${last.text}.` : 'It has not run yet.');
    if (last) console.log(`Everything it printed: ${log}`);
  }
}
