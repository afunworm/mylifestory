import { Injectable } from '@angular/core';

export type Role = 'admin' | 'editor' | 'reader';
export type Access = 'members' | 'password' | 'public';
export interface User { id: number; username: string; displayName: string; role: Role; createdAt: string }
export interface Status { version: string; site: string; setup: boolean; bookAccess: Access; darkMode: boolean; user: User | null }
export interface Session { token: string; user: User }
export interface SiteSettings { siteName: string; siteUrl: string; timezone: string; darkMode: boolean;
  bookAccess: Access; bookPassword: string; bookPasswordSaved: boolean;
  writingInstructions: string; autoCovers: boolean; bookCoverPrompt: string; chapterCoverPrompt: string; picturePrompt: string; imageProvider: 'gemini' | 'openai'; imageApiUrl: string; imageApiKey: string; imageApiKeySaved: boolean; imageModel: string; imageSize: string;
}
export type CoverKind = 'book' | 'chapter' | 'picture';
export type CoverPhotos = Record<CoverKind, { id: number; image: string }[]>;
export interface Person extends User { disabled: boolean }
export interface Invite { id: number; role: Role; note: string; expiresAt: string; createdAt: string }
export interface People { people: Person[]; invites: Invite[] }
export interface Connection { id: number; name: string; app: boolean; lastUsedAt: string | null; createdAt: string }
export interface Cover { image: string; state: 'none' | 'generating' | 'ready' | 'failed' }
export interface Chapter { id: number; number: number; title: string; status: 'planned' | 'writing' | 'done'; words: number; rev: number; cover: Cover }
export interface Book { rev: number; title: string; subtitle: string; author: string; description: string; cover: Cover; chapters: Chapter[] }
export interface ChapterText { id: number; rev: number; html: string }
/** Text and photos for the assistant to write from. */
export interface Note { id: number; author: string; text: string; photos: { id: number; image: string; caption: string }[]; usedAt: string | null; createdAt: string }
/** What an app sends when it asks to connect (the query of /authorize). */
export type AuthorizeRequest = Record<string, string>;

const TOKEN = 'cb-token';
/** Stands for the book's password, for people without an account. */
const READER = 'cb-reader';
const load = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
const save = (k: string, v: string | null) => { try { if (v) localStorage.setItem(k, v); else localStorage.removeItem(k); } catch { /* private mode */ } };

/** The one API client. Errors become Error(message) with the server's message, ready for Toasts.bad(e). */
@Injectable({ providedIn: 'root' })
export class Api {
  get token() { return load(TOKEN); }
  set token(t: string | null) { save(TOKEN, t); }

  private headers() {
    const h: Record<string, string> = {}, reader = load(READER);
    if (this.token) h['authorization'] = `Bearer ${this.token}`;
    if (reader) h['x-reader'] = reader;
    return h;
  }

  async req<T>(method: string, path: string, body?: unknown): Promise<T> {
    const headers = this.headers();
    const file = body instanceof Blob;
    if (body !== undefined) headers['content-type'] = file ? body.type : 'application/json';
    const r = await fetch(`/api${path}`, { method, headers, body: body === undefined ? undefined : file ? body : JSON.stringify(body) });
    const data = await r.json().catch(() => null);
    if (!r.ok) {
      const msg = Array.isArray(data?.message) ? data.message.join(', ') : data?.message;
      throw Object.assign(new Error(msg || `${r.status} ${r.statusText}`), { status: r.status });
    }
    return data as T;
  }
  get = <T>(p: string) => this.req<T>('GET', p);
  post = <T>(p: string, b: unknown = {}) => this.req<T>('POST', p, b);
  put = <T>(p: string, b: unknown) => this.req<T>('PUT', p, b);
  patch = <T>(p: string, b: unknown) => this.req<T>('PATCH', p, b);
  del = <T>(p: string) => this.req<T>('DELETE', p);

  status = () => this.get<Status>('/auth/status');
  login = (username: string, password: string) => this.post<Session>('/auth/login', { username, password });
  setup = (username: string, password: string) => this.post<Session>('/auth/setup', { username, password });
  invitation = (token: string) => this.post<{ role: Role }>('/auth/invite', { token });
  join = (token: string, username: string, password: string) => this.post<Session>('/auth/join', { token, username, password });
  logoutEverywhere = () => this.post<{ ok: true }>('/auth/logout-everywhere');
  settings = () => this.get<SiteSettings>('/admin/settings');
  saveSettings = (s: Partial<SiteSettings>) => this.put<SiteSettings>('/admin/settings', s);
  emptyBook = () => this.post<{ ok: true }>('/admin/book/empty', { confirm: 'EMPTY' });
  coverPhotos = () => this.get<CoverPhotos>('/admin/cover-photos');
  addCoverPhoto = (kind: CoverKind, file: File) => this.post<CoverPhotos>(`/admin/cover-photos/${kind}`, file);
  removeCoverPhoto = (id: number) => this.del<CoverPhotos>(`/admin/cover-photos/${id}`);

  people = () => this.get<People>('/people');
  updatePerson = (id: number, p: { role?: Role; disabled?: boolean }) => this.patch<People>(`/people/${id}`, p);
  removePerson = (id: number) => this.del<People>(`/people/${id}`);
  invite = (role: Role, note: string) => this.post<{ link: string }>('/people/invites', { role, note });
  removeInvite = (id: number) => this.del<People>(`/people/invites/${id}`);

  notes = () => this.get<Note[]>('/notes');
  addNote = (text: string, photos: { data: string; caption: string }[]) => this.post<Note[]>('/notes', { text, photos });
  updateNote = (id: number, p: { text?: string; used?: boolean }) => this.patch<Note[]>(`/notes/${id}`, p);
  removeNote = (id: number) => this.del<Note[]>(`/notes/${id}`);

  connections = () => this.get<Connection[]>('/connections');
  createKey = (name: string) => this.post<{ key: string }>('/connections', { name });
  removeConnection = (id: number) => this.del<Connection[]>(`/connections/${id}`);
  checkApp = (q: AuthorizeRequest) => this.post<{ name: string; host: string }>('/oauth/check', q);
  decideApp = (request: AuthorizeRequest, allow: boolean) => this.post<{ redirect: string }>('/oauth/decide', { request, allow });

  book = () => this.get<Book>('/book');
  chapter = (id: number) => this.get<ChapterText>(`/book/chapters/${id}`);
  async unlock(password: string) { save(READER, (await this.post<{ reader: string }>('/book/unlock', { password })).reader); }

  /** Calls `changed` now and after every change to the book, until the connection ends or `signal` stops it. */
  async watchBook(changed: () => void, signal: AbortSignal) {
    const r = await fetch('/api/book/events', { headers: this.headers(), signal });
    if (!r.ok || !r.body) throw Object.assign(new Error('No live updates'), { status: r.status });
    const reader = r.body.getReader(), text = new TextDecoder();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return;
      if (text.decode(value, { stream: true }).includes('data:')) changed();
    }
  }
}
