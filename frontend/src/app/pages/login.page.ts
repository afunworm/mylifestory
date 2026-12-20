import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { Toasts } from '../../wormkit/angular';
import { Api } from '../core/api';
import { Auth } from '../core/auth';

/** Sign in, create an account (when sign-ups are open), or, on a fresh install, create the admin account. */
@Component({
  selector: 'cb-login',
  imports: [FormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="wrap">
      <form class="card" (ngSubmit)="submit()">
        <div class="mark">{{ initial() }}</div>
        <h1>{{ title() }}</h1>
        <p class="muted">{{ setup() ? 'This is a new install. The first account is the admin.' : 'Welcome to ' + (auth.status()?.site ?? '') + '.' }}</p>
        <div class="field"><label for="u">Username</label><input id="u" name="u" [(ngModel)]="username" autocomplete="username" required autofocus /></div>
        <div class="field"><label for="p">Password</label><input id="p" name="p" type="password" [(ngModel)]="password" [autocomplete]="mode() === 'login' ? 'current-password' : 'new-password'" required />
          @if (mode() !== 'login') { <div class="hint">At least 10 characters.</div> }</div>
        <button class="primary block" [disabled]="busy()">@if (busy()) {<span class="spinner"></span>} {{ title() }}</button>
        @if (!setup() && auth.status()?.signup) {
          <p class="switch-mode muted small">
            @if (mode() === 'login') { New here? <a href="" (click)="$event.preventDefault(); mode.set('register')">Create an account</a> }
            @else { Have an account? <a href="" (click)="$event.preventDefault(); mode.set('login')">Sign in</a> }
          </p>
        }
      </form>
    </div>`,
  styles: [`
    .wrap { min-height: 100vh; display: grid; place-items: center; padding: 20px; }
    .card { width: 100%; max-width: 380px; padding: 30px; }
    .mark { width: 44px; height: 44px; border-radius: 13px; background: var(--grad); color: var(--accent-ink); display: grid; place-items: center; font-weight: 800; font-size: 20px; margin-bottom: 16px; }
    h1 { margin-bottom: 6px; } p.muted { margin-bottom: 22px; }
    .switch-mode { margin-top: 16px; text-align: center; }
  `],
})
export class LoginPage {
  readonly auth = inject(Auth);
  private api = inject(Api);
  private router = inject(Router);
  private toasts = inject(Toasts);
  username = '';
  password = '';
  readonly busy = signal(false);
  readonly mode = signal<'login' | 'register'>('login');
  readonly setup = computed(() => !!this.auth.status()?.setup);
  readonly title = computed(() => this.setup() ? 'Create the admin account' : this.mode() === 'login' ? 'Sign in' : 'Create an account');
  readonly initial = computed(() => (this.auth.status()?.site ?? '?').slice(0, 1).toUpperCase());

  constructor() { if (!this.auth.status()) this.auth.load().then(s => { if (s.user) this.router.navigateByUrl('/'); }); }

  async submit() {
    this.busy.set(true);
    try {
      const go = this.setup() ? this.api.setup : this.mode() === 'register' ? this.api.register : this.api.login;
      await this.auth.signIn(await go(this.username.trim(), this.password));
      this.router.navigateByUrl('/');
    } catch (e) { this.toasts.bad(e); } finally { this.busy.set(false); }
  }
}
