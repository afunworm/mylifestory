import { BadRequestException, Injectable } from '@nestjs/common';
import crypto from 'node:crypto';
import { DbService } from '../db/db.service';
import { bool, clampStr, json, secretFile } from '../common/util';

export type ImageProvider = 'gemini' | 'openai';
export const IMAGE_DEFAULTS: Record<ImageProvider, { url: string; model: string; size: string }> = {
  gemini: { url: 'https://generativelanguage.googleapis.com/v1beta', model: 'gemini-3.1-flash-image', size: '1K' },
  openai: { url: 'https://api.openai.com/v1', model: 'gpt-image-2.6-sunburst', size: '1024x1536' },
};

/** Every site setting. Add new ones here with a default (and in validate()), not as env vars. */
export interface Settings {
  siteName: string;
  /** the public address, for links in emails and docs; empty = taken from each request */
  siteUrl: string;
  /** IANA zone used to show and schedule times */
  timezone: string;
  /** false: the site is always light, for everyone */
  darkMode: boolean;
  /** who may read the book: people with an account, anyone with the book's password, or everyone */
  bookAccess: 'members' | 'password' | 'public';
  bookPassword: string;
  /** make a cover as soon as a chapter is done */
  autoCovers: boolean;
  /** what the assistant is told about writing, on connecting and with get_book */
  writingInstructions: string;
  /** what the image service is always told, for the cover of the book, those of its chapters, and pictures in the text */
  bookCoverPrompt: string;
  chapterCoverPrompt: string;
  picturePrompt: string;
  /** gemini: Google's Interactions API. openai: OpenAI's images API, which other services speak too */
  imageProvider: ImageProvider;
  /** address, model and size: empty means the provider's default (IMAGE_DEFAULTS) */
  imageApiUrl: string;
  imageApiKey: string;
  imageModel: string;
  imageSize: string;
}

const COVER_RULES = 'Painterly, atmospheric book illustration with a limited palette. Portrait format, filled to the edges. No text, letters, titles, borders or watermarks in the picture.';
const DEFAULTS: Settings = {
  siteName: 'My Life Story', siteUrl: '', timezone: 'UTC', darkMode: true, bookAccess: 'members', bookPassword: '',
  writingInstructions: `- Before you write, read the table of contents with the summary of every chapter, so you know where the book is going.
- Before you write or change a chapter, read the whole chapter before it and the whole chapter after it. If one isn't written yet, go by its summary.
- Pick up where the chapter before leaves off, and lead into the one after. Keep the voice, tense and point of view of the rest of the book.
- Check names, places, dates and facts with search_book instead of relying on memory.
- If what you write changes something in another chapter, say so and offer to fix it there.`,
  bookCoverPrompt: `Make the front cover art of a book. From what you are told about it, choose the one image that captures the whole book and makes people want to open it. ${COVER_RULES}`,
  chapterCoverPrompt: `Make the full-page picture that opens a chapter of a book. Read the chapter, decide which moment, place or object fits it best, and show that one thing. Don't give away how it ends. ${COVER_RULES}`,
  picturePrompt: 'Make a picture that goes between the paragraphs of a book. Painterly, atmospheric book illustration with a limited palette, one clear subject. No text, letters, borders or watermarks in the picture.',
  autoCovers: true, imageProvider: 'gemini', imageApiUrl: '', imageApiKey: '', imageModel: '', imageSize: '',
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
    // Before 0.3.0 there was only the OpenAI kind, saved with its defaults. Keep it where it was in use.
    if (Object.keys(saved).length && !saved.imageProvider) Object.assign(saved, saved.imageApiKey ? { imageProvider: 'openai' } : { imageApiUrl: '', imageModel: '', imageSize: '' });
    // Until 0.11.0 the site was called Claude Book; a site that kept that name gets the new one.
    if (saved.siteName === 'Claude Book') delete saved.siteName;
    const s = { ...DEFAULTS, ...saved } as Settings;
    for (const k of SECRET_FIELDS) (s as any)[k] = open(String(s[k] ?? ''));
    return (this.cache = s);
  }

  /** The image service to use, with the defaults filled in. */
  image() {
    const s = this.get(), d = IMAGE_DEFAULTS[s.imageProvider];
    return { provider: s.imageProvider, key: s.imageApiKey, url: s.imageApiUrl || d.url, model: s.imageModel || d.model, size: s.imageSize || d.size };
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
    if ('darkMode' in patch) next.darkMode = bool(patch.darkMode);
    if ('bookAccess' in patch) {
      if (!['members', 'password', 'public'].includes(String(patch.bookAccess))) throw new BadRequestException('Book access: members, password or public');
      next.bookAccess = patch.bookAccess as Settings['bookAccess'];
    }
    if ('autoCovers' in patch) next.autoCovers = bool(patch.autoCovers);
    for (const k of ['writingInstructions', 'bookCoverPrompt', 'chapterCoverPrompt', 'picturePrompt'] as const) if (k in patch) next[k] = clampStr(patch[k], 6000) || DEFAULTS[k];
    if ('imageProvider' in patch) {
      if (!Object.hasOwn(IMAGE_DEFAULTS, String(patch.imageProvider))) throw new BadRequestException('Image service: gemini or openai');
      next.imageProvider = patch.imageProvider as ImageProvider;
      // One service's key must never be sent to another, and its model and size mean nothing there.
      if (next.imageProvider !== cur.imageProvider) next.imageApiKey = next.imageApiUrl = next.imageModel = next.imageSize = '';
    }
    if ('imageApiUrl' in patch) {
      const u = clampStr(patch.imageApiUrl, 300).replace(/\/+$/, '');
      if (u && !/^https?:\/\/[^\s/]+/.test(u)) throw new BadRequestException('Image API address must start with https:// (or http://)');
      next.imageApiUrl = u;
    }
    if ('imageModel' in patch) next.imageModel = clampStr(patch.imageModel, 100);
    if ('imageSize' in patch) {
      const z = clampStr(patch.imageSize, 20), gemini = next.imageProvider === 'gemini';
      if (z && !(gemini ? /^(512|1K|2K|4K)$/ : /^(auto|\d{2,5}x\d{2,5})$/).test(z)) throw new BadRequestException(gemini ? 'Image size: 512, 1K, 2K or 4K' : 'Image size looks like 1024x1536');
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
