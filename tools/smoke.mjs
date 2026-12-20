#!/usr/bin/env node
// Smoke test: the wormkit check, then a server on an empty data folder and a walk through the API.
//   node tools/smoke.mjs                 (build first: npx tsc -p backend/tsconfig.json, cd frontend && npx ng build)
//   node tools/smoke.mjs http://host:port   against a server you started yourself (skips starting one)
// Add a request here for every endpoint you add (and a refusal for routes that need a role or scope).
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
let failed = 0, passed = 0;
const ok = (cond, what) => { if (cond) passed++; else { failed++; console.error(`  \x1b[31mFAIL\x1b[0m ${what}`); } };

// 1. The app follows the kit.
const check = spawnSync(process.execPath, [join(ROOT, 'frontend', 'src', 'wormkit', 'check.mjs')], { stdio: 'inherit' });
ok(check.status === 0, 'wormkit check');

// 2. A server on an empty data folder.
let base = process.argv[2], srv, data;
if (!base) {
  data = mkdtempSync(join(tmpdir(), 'claudebook-smoke-'));
  const port = 20000 + Math.floor(Math.random() * 20000);
  base = `http://127.0.0.1:${port}`;
  srv = spawn(process.execPath, [join(ROOT, 'backend', 'dist', 'main.js')], { env: { ...process.env, PORT: String(port), DATA_DIR: data }, stdio: ['ignore', 'pipe', 'inherit'] });
  for (let i = 0; i < 100; i++) {
    try { if ((await fetch(`${base}/api/auth/status`)).ok) break; } catch { /* starting */ }
    await new Promise(r => setTimeout(r, 150));
  }
}

const call = async (method, path, body, token) => {
  const r = await fetch(base + path, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const text = await r.text();
  let json = null; try { json = JSON.parse(text); } catch { /* not json */ }
  return { status: r.status, json, text, type: r.headers.get('content-type') || '' };
};

try {
  let r = await call('GET', '/api/auth/status');
  ok(r.status === 200 && r.json.setup === true && r.json.version, 'status: needs setup on an empty database');

  r = await call('POST', '/api/auth/setup', { username: 'admin', password: 'short' });
  ok(r.status === 400, 'setup: refuses a short password');
  r = await call('POST', '/api/auth/setup', { username: 'admin', password: 'correct horse battery' });
  ok(r.status === 201 && r.json.token && r.json.user.role === 'admin', 'setup: first account is the admin');
  const admin = r.json?.token;
  r = await call('POST', '/api/auth/setup', { username: 'again', password: 'correct horse battery' });
  ok(r.status === 403, 'setup: only once');

  r = await call('POST', '/api/auth/login', { username: 'admin', password: 'wrong password' });
  ok(r.status === 401, 'login: wrong password refused');
  r = await call('POST', '/api/auth/login', { username: 'ADMIN', password: 'correct horse battery' });
  ok(r.status === 201 && r.json.token, 'login: works (username is case-insensitive)');

  r = await call('GET', '/api/auth/me');
  ok(r.status === 401, 'me: needs a session');
  r = await call('GET', '/api/auth/me', null, admin);
  ok(r.status === 200 && r.json.username === 'admin', 'me: returns the account');

  r = await call('POST', '/api/auth/register', { username: 'bob', password: 'another long one' });
  ok(r.status === 403, 'register: closed by default');
  r = await call('PUT', '/api/admin/settings', { siteName: 'Smoke', allowSignup: true, timezone: 'Not/AZone' }, admin);
  ok(r.status === 400, 'settings: refuses an unknown time zone');
  r = await call('PUT', '/api/admin/settings', { siteName: 'Smoke', allowSignup: true, timezone: 'Europe/Berlin' }, admin);
  ok(r.status === 200 && r.json.siteName === 'Smoke' && r.json.allowSignup === true, 'settings: saved');
  r = await call('POST', '/api/auth/register', { username: 'bob', password: 'another long one' });
  ok(r.status === 201 && r.json.user.role === 'user', 'register: open after the setting');
  const bob = r.json?.token;
  r = await call('GET', '/api/admin/settings', null, bob);
  ok(r.status === 403, 'settings: admins only');

  r = await call('POST', '/api/auth/logout-everywhere', null, bob);
  ok(r.status === 201, 'logout everywhere');
  r = await call('GET', '/api/auth/me', null, bob);
  ok(r.status === 401, 'old token no longer works');

  r = await call('GET', '/api/auth/status');
  ok(r.json.site === 'Smoke' && r.json.setup === false, 'status: site name, setup done');

  r = await call('GET', '/docs');
  ok(r.status === 200 && r.type.includes('html') && r.text.includes('Smoke'), '/docs renders');
  r = await call('GET', '/docs/api.md');
  ok(r.status === 200 && r.type.includes('markdown') && !r.text.includes('{{BASE}}'), '/docs/api.md with placeholders filled');
  r = await call('GET', '/api/openapi.json');
  ok(r.status === 200 && r.json.openapi?.startsWith('3.'), '/api/openapi.json');

  r = await call('GET', '/');
  ok(r.status === 200 && r.text.includes('<app-root'), 'the web app');
  r = await call('GET', '/some/deep/link');
  ok(r.status === 200 && r.text.includes('<app-root'), 'deep links get the web app');
  r = await call('GET', '/api/nope');
  ok(r.status === 404, 'unknown API route is a 404');
} catch (e) {
  failed++; console.error(e);
} finally {
  srv?.kill();
  if (data) setTimeout(() => { try { rmSync(data, { recursive: true, force: true }); } catch { /* still locked */ } }, 300);
}

console.log(failed ? `\x1b[31m${failed} failed\x1b[0m, ${passed} passed` : `\x1b[32mall ${passed} passed\x1b[0m`);
process.exitCode = failed ? 1 : 0;
