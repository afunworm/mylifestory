import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

/** Where everything lives: the SQLite file and generated secrets. Docker: /data (a named volume). */
export const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(__dirname, '..', '..', '..', 'data'));
fs.mkdirSync(DATA_DIR, { recursive: true });

/** A secret generated once and kept in DATA_DIR (unless the environment gives one). */
export function secretFile(name: string, env?: string): string {
  if (env && process.env[env]) return process.env[env]!;
  const f = path.join(DATA_DIR, name);
  if (!fs.existsSync(f)) fs.writeFileSync(f, crypto.randomBytes(48).toString('hex'), { mode: 0o600 });
  return fs.readFileSync(f, 'utf8').trim();
}

export const now = () => new Date().toISOString();
export const clampStr = (v: unknown, max: number) => String(v ?? '').trim().slice(0, max);
export const bool = (v: unknown) => v === true || v === 1 || v === '1' || v === 'true';
export function json<T>(s: string | null | undefined, def: T): T { try { return s ? JSON.parse(s) : def; } catch { return def; } }
