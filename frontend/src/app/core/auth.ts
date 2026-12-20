import { Injectable, computed, inject, signal } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { Api, Session, Status } from './api';

/** Who is signed in. status() is loaded once at start (and after signing in or out). */
@Injectable({ providedIn: 'root' })
export class Auth {
  private api = inject(Api);
  readonly status = signal<Status | null>(null);
  readonly user = computed(() => this.status()?.user ?? null);
  /** False when an admin turned dark mode off for everyone. */
  readonly darkMode = computed(() => this.status()?.darkMode ?? !document.documentElement.hasAttribute('data-light-only'));
  readonly canWrite = computed(() => this.user()?.role === 'admin' || this.user()?.role === 'editor');
  readonly isAdmin = computed(() => this.user()?.role === 'admin');

  async load() { this.status.set(await this.api.status()); return this.status()!; }
  async signIn(s: Session) { this.api.token = s.token; await this.load(); }
  async signOut() { this.api.token = null; await this.load(); }
}

export const signedIn: CanActivateFn = async (_, state) => {
  const auth = inject(Auth), router = inject(Router);
  const s = auth.status() ?? await auth.load();
  return s.user ? true : router.createUrlTree(['/login'], state.url === '/' ? {} : { queryParams: { next: state.url } });
};

export const writerGuard: CanActivateFn = () => inject(Auth).canWrite() || inject(Router).parseUrl('/');
export const adminGuard: CanActivateFn = () => inject(Auth).isAdmin() || inject(Router).parseUrl('/');
