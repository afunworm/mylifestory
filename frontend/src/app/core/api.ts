import { Injectable } from '@angular/core';

export interface User { id: number; username: string; displayName: string; role: 'admin' | 'user'; createdAt: string }
export interface Status { version: string; site: string; setup: boolean; signup: boolean; user: User | null }
export interface Session { token: string; user: User }
export interface SiteSettings { siteName: string; siteUrl: string; timezone: string; allowSignup: boolean }

const TOKEN = 'cb-token';

/** The one API client. Errors become Error(message) with the server's message, ready for Toasts.bad(e). */
@Injectable({ providedIn: 'root' })
export class Api {
  get token() { try { return localStorage.getItem(TOKEN); } catch { return null; } }
  set token(t: string | null) { try { if (t) localStorage.setItem(TOKEN, t); else localStorage.removeItem(TOKEN); } catch { /* private mode */ } }

  async req<T>(method: string, path: string, body?: unknown): Promise<T> {
    const headers: Record<string, string> = {};
    if (body !== undefined) headers['content-type'] = 'application/json';
    if (this.token) headers['authorization'] = `Bearer ${this.token}`;
    const r = await fetch(`/api${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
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
  del = <T>(p: string) => this.req<T>('DELETE', p);

  status = () => this.get<Status>('/auth/status');
  login = (username: string, password: string) => this.post<Session>('/auth/login', { username, password });
  setup = (username: string, password: string) => this.post<Session>('/auth/setup', { username, password });
  register = (username: string, password: string) => this.post<Session>('/auth/register', { username, password });
  logoutEverywhere = () => this.post<{ ok: true }>('/auth/logout-everywhere');
  settings = () => this.get<SiteSettings>('/admin/settings');
  saveSettings = (s: Partial<SiteSettings>) => this.put<SiteSettings>('/admin/settings', s);
}
