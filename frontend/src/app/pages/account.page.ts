import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { DatePipe } from '@angular/common';
import { Router } from '@angular/router';
import { Dialogs, Theme, Toasts } from '../../wormkit/angular';
import type { ThemePref } from '../../wormkit/angular';
import { Api } from '../core/api';
import { Auth } from '../core/auth';

@Component({
  selector: 'cb-account',
  imports: [DatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="page narrow">
      <div class="page-head"><h1>Account<div class="sub">Your sign-in and how the app looks for you.</div></h1></div>
      <div class="card">
        <h2>Profile</h2><div class="sub">Who you are on this site.</div>
        <dl class="kv"><dt>Username</dt><dd>{{ auth.user()?.username }}</dd><dt>Role</dt><dd><span class="chip" [class.accent]="auth.isAdmin()">{{ auth.user()?.role }}</span></dd><dt>Since</dt><dd>{{ auth.user()?.createdAt | date }}</dd></dl>
      </div>
      @if (auth.darkMode()) {
      <div class="card">
        <h2>Appearance</h2><div class="sub">Dark, light, or follow this device.</div>
        <div class="seg">@for (t of themes; track t) {<button [class.on]="theme.pref() === t" (click)="theme.pref.set(t)">{{ t === 'system' ? 'System' : t === 'dark' ? 'Dark' : 'Light' }}</button>}</div>
      </div>
      }
      <div class="card">
        <h2>Sessions</h2><div class="sub">Sign out on every device, for example after losing a phone.</div>
        <button class="danger" (click)="everywhere()">Sign out everywhere</button>
      </div>
    </div>`,
})
export class AccountPage {
  readonly auth = inject(Auth);
  readonly theme = inject(Theme);
  private api = inject(Api);
  private dialogs = inject(Dialogs);
  private toasts = inject(Toasts);
  private router = inject(Router);
  readonly themes: ThemePref[] = ['system', 'dark', 'light'];

  async everywhere() {
    if (!await this.dialogs.confirm('Sign out everywhere?', 'Every device, this one included, has to sign in again.', { ok: 'Sign out everywhere', danger: true })) return;
    try { await this.api.logoutEverywhere(); await this.auth.signOut(); this.router.navigateByUrl('/login'); } catch (e) { this.toasts.bad(e); }
  }
}
