import { BadRequestException, Injectable } from '@nestjs/common';
import crypto from 'node:crypto';
import { DbService } from '../db/db.service';
import { bool, clampStr, json, secretFile } from '../common/util';

/** Every site setting. Add new ones here with a default (and in validate()), not as env vars. */
export interface Settings {
  siteName: string;
  /** the public address, for links in emails and docs; empty = taken from each request */
  siteUrl: string;
  /** IANA zone used to show and schedule times */
  timezone: string;
  /** anyone may create an account (otherwise only the admin's setup) */
  allowSignup: boolean;
}

const DEFAULTS: Settings = { siteName: 'Claude Book', siteUrl: '', timezone: 'UTC', allowSignup: false };

/** Settings that are secrets (passwords, tokens, keys): encrypted at rest and never sent to the browser. */
const SECRET_FIELDS: (keyof Settings)[] = [];

const KEY = crypto.createHash('sha256').update(secretFile('settings.key', 'SETTINGS_KEY')).digest();
const seal = (s: string) => {
  const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', KEY, iv);
  const enc = Buffer.concat([c.update(s, 'utf8'), c.final()]);
  return `enc:${Buffer.concat([iv, c.getAuthTag(), enc]).toString('base64')}`;
};
const open = (s: string) => {
  if (!s.startsWith('enc:')) return s;
  try {
    const b = Buffer.from(s.slice(4), 'base64'), d = crypto.createDecipheriv('aes-256-gcm', KEY, b.subarray(0, 12));
    d.setAuthTag(b.subarray(12, 28));
    return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8');
  } catch { return ''; }
};
const validZone = (z: string) => { try { new Intl.DateTimeFormat('en', { timeZone: z }); return true; } catch { return false; } };

@Injectable()
export class SettingsService {
  private cache: Settings | null = null;
  constructor(private readonly dbs: DbService) {}

  /** The settings, secrets decrypted (server side only). */
  get(): Settings {
    if (this.cache) return this.cache;
    const saved = json<Partial<Settings>>(this.dbs.get<{ v: string }>(`SELECT v FROM settings WHERE k = 'site'`)?.v, {});
    const s = { ...DEFAULTS, ...saved } as Settings;
    for (const k of SECRET_FIELDS) (s as any)[k] = open(String(s[k] ?? ''));
    return (this.cache = s);
  }

  /** What the admin page gets: secrets blanked, with `<name>Saved` saying whether one is stored. */
  forBrowser() {
    const s: Record<string, unknown> = { ...this.get() };
    for (const k of SECRET_FIELDS) { s[`${k}Saved`] = !!s[k]; s[k] = ''; }
    return s;
  }

  update(patch: Record<string, unknown>) {
    const cur = this.get(), next: Settings = { ...cur };
    if ('siteName' in patch) next.siteName = clampStr(patch.siteName, 60) || DEFAULTS.siteName;
    if ('siteUrl' in patch) {
      const u = clampStr(patch.siteUrl, 300).replace(/\/+$/, '');
      if (u && !/^https?:\/\/[^\s/]+/.test(u)) throw new BadRequestException('Site URL must start with https:// (or http://)');
      next.siteUrl = u;
    }
    if ('timezone' in patch) {
      const z = clampStr(patch.timezone, 64) || 'UTC';
      if (!validZone(z)) throw new BadRequestException(`"${z}" is not a time zone (try Europe/Berlin or America/New_York)`);
      next.timezone = z;
    }
    if ('allowSignup' in patch) next.allowSignup = bool(patch.allowSignup);
    // A secret is only replaced when a new value is typed (the browser never has the old one).
    for (const k of SECRET_FIELDS) if (typeof patch[k] === 'string' && patch[k]) (next as any)[k] = patch[k];

    const stored: Record<string, unknown> = { ...next };
    for (const k of SECRET_FIELDS) stored[k] = next[k] ? seal(String(next[k])) : '';
    this.dbs.run(`INSERT INTO settings (k, v) VALUES ('site', ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v`, JSON.stringify(stored));
    this.cache = null;
    return this.forBrowser();
  }
}
