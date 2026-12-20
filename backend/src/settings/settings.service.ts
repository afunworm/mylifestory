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
  /** who may read the book: people with an account, anyone with the book's password, or everyone */
  bookAccess: 'members' | 'password' | 'public';
  bookPassword: string;
  /** make a cover as soon as a chapter is done */
  autoCovers: boolean;
  /** an OpenAI-compatible image API: POST <imageApiUrl>/images/generations */
  imageApiUrl: string;
  imageApiKey: string;
  imageModel: string;
  imageSize: string;
}

const DEFAULTS: Settings = {
  siteName: 'Claude Book', siteUrl: '', timezone: 'UTC', bookAccess: 'members', bookPassword: '',
  autoCovers: true, imageApiUrl: 'https://api.openai.com/v1', imageApiKey: '', imageModel: 'gpt-image-2', imageSize: '1024x1536',
};

/** Settings that are secrets (passwords, tokens, keys): encrypted at rest and never sent to the browser. */
const SECRET_FIELDS: (keyof Settings)[] = ['bookPassword', 'imageApiKey'];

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

  /** Stands for the current book password inside reader tokens, so changing the password ends them. */
  bookPasswordTag() { return crypto.createHmac('sha256', KEY).update(this.get().bookPassword).digest('hex').slice(0, 24); }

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
    if ('bookAccess' in patch) {
      if (!['members', 'password', 'public'].includes(String(patch.bookAccess))) throw new BadRequestException('Book access: members, password or public');
      next.bookAccess = patch.bookAccess as Settings['bookAccess'];
    }
    if ('autoCovers' in patch) next.autoCovers = bool(patch.autoCovers);
    if ('imageApiUrl' in patch) {
      const u = clampStr(patch.imageApiUrl, 300).replace(/\/+$/, '') || DEFAULTS.imageApiUrl;
      if (!/^https?:\/\/[^\s/]+/.test(u)) throw new BadRequestException('Image API address must start with https:// (or http://)');
      next.imageApiUrl = u;
    }
    if ('imageModel' in patch) next.imageModel = clampStr(patch.imageModel, 100) || DEFAULTS.imageModel;
    if ('imageSize' in patch) {
      const z = clampStr(patch.imageSize, 20) || DEFAULTS.imageSize;
      if (!/^(auto|\d{2,5}x\d{2,5})$/.test(z)) throw new BadRequestException('Image size looks like 1024x1536');
      next.imageSize = z;
    }
    // A secret is only replaced when a new value is typed (the browser never has the old one).
    for (const k of SECRET_FIELDS) if (typeof patch[k] === 'string' && patch[k]) (next as any)[k] = patch[k];

    if (next.bookPassword && next.bookPassword.length < 4) throw new BadRequestException('Book password: at least 4 characters');
    if (next.bookAccess === 'password' && !next.bookPassword) throw new BadRequestException('Choose a password for the book first');

    const stored: Record<string, unknown> = { ...next };
    for (const k of SECRET_FIELDS) stored[k] = next[k] ? seal(String(next[k])) : '';
    this.dbs.run(`INSERT INTO settings (k, v) VALUES ('site', ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v`, JSON.stringify(stored));
    this.cache = null;
    return this.forBrowser();
  }
}
