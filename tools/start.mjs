// One command to run My Life Story:  npm start   (from the repo root)
// Installs dependencies when needed, rebuilds the frontend / backend only when their sources changed,
// then starts the server on http://localhost:3700 (PORT env to change it; data in DATA_DIR, default ./data).
// Angular 22 needs Node >= 22.22: if this Node is older, a newer one installed via nvm / nvm-windows is used for the builds and the server.
import { spawnSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FE = path.join(ROOT, 'frontend'), BE = path.join(ROOT, 'backend');
const MIN = [22, 22];
const say = m => console.log(`\x1b[33m[My Life Story]\x1b[0m ${m}`);
const die = m => { console.error(`\x1b[31m[My Life Story]\x1b[0m ${m}`); process.exit(1); };

/* ---------- a Node new enough for Angular 22 ---------- */
const ver = v => String(v).replace(/^v/, '').split('.').map(Number);
const okVer = v => { const [a, b] = ver(v); return a > MIN[0] || (a === MIN[0] && b >= MIN[1]); };
function findNode() {
  if (okVer(process.version)) return process.execPath;
  const exe = process.platform === 'win32' ? 'node.exe' : path.join('bin', 'node');
  const dirs = [process.env.NVM_HOME, process.env.APPDATA && path.join(process.env.APPDATA, 'nvm'),
    process.env.NVM_DIR && path.join(process.env.NVM_DIR, 'versions', 'node'), path.join(os.homedir(), '.nvm', 'versions', 'node')].filter(Boolean);
  const found = [];
  for (const d of dirs) {
    if (!fs.existsSync(d)) continue;
    for (const v of fs.readdirSync(d)) if (/^v\d+\.\d+\.\d+$/.test(v) && okVer(v) && fs.existsSync(path.join(d, v, exe))) found.push([v, path.join(d, v, exe)]);
  }
  found.sort((a, b) => { const x = ver(a[0]), y = ver(b[0]); return y[0] - x[0] || y[1] - x[1] || y[2] - x[2]; });
  if (!found.length) die(`Node ${process.version} is too old for Angular 22 (needs >= ${MIN.join('.')}). Install Node 24 (e.g. "nvm install 24") and run again.`);
  say(`Node ${process.version} is too old for Angular 22, using ${found[0][0]} from nvm`);
  return found[0][1];
}
const NODE = findNode();
const NPM_CLI = path.join(path.dirname(NODE), process.platform === 'win32' ? '' : '..', process.platform === 'win32' ? 'node_modules/npm/bin/npm-cli.js' : 'lib/node_modules/npm/bin/npm-cli.js');

function run(args, cwd, label) {
  say(label);
  const r = spawnSync(NODE, args, { cwd, stdio: 'inherit', env: { ...process.env, PATH: `${path.dirname(NODE)}${path.delimiter}${process.env.PATH}` } });
  if (r.status !== 0) die(`${label} failed`);
}
const npm = (args, cwd, label) => fs.existsSync(NPM_CLI)
  ? run([NPM_CLI, ...args], cwd, label)
  : (say(label), spawnSync(process.platform === 'win32' ? 'npm.cmd' : 'npm', args, { cwd, stdio: 'inherit', shell: true }).status === 0 || die(`${label} failed`));

/* ---------- newest modification time under some paths ---------- */
function newest(...ps) {
  let t = 0;
  const walk = p => {
    if (!fs.existsSync(p)) return;
    const s = fs.statSync(p);
    if (s.isDirectory()) { for (const f of fs.readdirSync(p)) if (f !== 'node_modules') walk(path.join(p, f)); }
    else t = Math.max(t, s.mtimeMs);
  };
  ps.forEach(walk);
  return t;
}
const mtime = p => (fs.existsSync(p) ? fs.statSync(p).mtimeMs : 0);

/* ---------- install, build when stale, start ---------- */
for (const [dir, name] of [[FE, 'frontend'], [BE, 'backend']]) {
  const marker = path.join(dir, 'node_modules', '.package-lock.json');
  if (!fs.existsSync(marker) || mtime(path.join(dir, 'package-lock.json')) > mtime(marker)) npm(['ci', '--no-audit', '--no-fund'], dir, `Installing ${name} dependencies…`);
}

const feOut = path.join(FE, 'dist', 'frontend', 'browser', 'index.html');
if (newest(path.join(FE, 'src'), path.join(FE, 'public'), path.join(FE, 'angular.json'), path.join(FE, 'package.json')) > mtime(feOut)) {
  run([path.join(FE, 'node_modules', '@angular', 'cli', 'bin', 'ng.js'), 'build'], FE, 'Building the frontend…');
} else say('Frontend is up to date');

const beOut = path.join(BE, 'dist', 'main.js');
if (newest(path.join(BE, 'src'), path.join(BE, 'tsconfig.json')) > mtime(beOut)) run([path.join(BE, 'node_modules', 'typescript', 'bin', 'tsc'), '-p', 'tsconfig.json'], BE, 'Building the backend…');
else say('Backend is up to date');

say(`Starting on http://localhost:${process.env.PORT || 3700}  (Ctrl+C to stop)`);
// exit code 75: the server asks to be started again
let srv;
const start = () => {
  srv = spawn(NODE, [beOut], { cwd: BE, stdio: 'inherit' });
  srv.on('exit', code => { if (code === 75) { say('Restarting to apply the restored backup…'); start(); } else process.exit(code ?? 0); });
};
start();
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => srv.kill(sig));
