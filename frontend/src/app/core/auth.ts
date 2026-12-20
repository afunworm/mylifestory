import { Injectable, computed, inject, signal } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { Api, Session, Status } from './api';

/** Who is signed in. status() is loaded once at start (and after signing in or out). */
@Injectable({ providedIn: 'root' })
export class Auth {
  private api = inject(Api);
  readonly status = signal<Status | null>(null);
  readonly user = computed(() => this.status()?.user ?? null);
  readonly isAdmin = computed(() => this.user()?.role === 'admin');

  async load() { this.status.set(await this.api.status()); return this.status()!; }
  async signIn(s: Session) { this.api.token = s.token; await this.load(); }
  async signOut() { this.api.token = null; await this.load(); }
}

export const signedIn: CanActivateFn = async () => {
  const auth = inject(Auth), router = inject(Router);
  const s = auth.status() ?? await auth.load();
  return s.user ? true : router.parseUrl('/login');
};

export const adminGuard: CanActivateFn = () => inject(Auth).isAdmin() || inject(Router).parseUrl('/');
