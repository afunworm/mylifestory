import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { Toasts } from '../../wormkit/angular';
import { Api } from '../core/api';
import { Auth } from '../core/auth';

/** Sign in, or, on a fresh install, create the admin account. Everyone else joins with an invite link. */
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
        <div class="field"><label for="p">Password</label><input id="p" name="p" type="password" [(ngModel)]="password" [autocomplete]="setup() ? 'new-password' : 'current-password'" required />
          @if (setup()) { <div class="hint">At least 10 characters.</div> }</div>
        <button class="primary block" [disabled]="busy()">@if (busy()) {<span class="spinner"></span>} {{ title() }}</button>
      </form>
    </div>`,
  styles: [`
    .wrap { min-height: 100vh; display: grid; place-items: center; padding: 20px; }
    .card { width: 100%; max-width: 380px; padding: 30px; }
    .mark { width: 44px; height: 44px; border-radius: 13px; background: var(--grad); color: var(--accent-ink); display: grid; place-items: center; font-weight: 800; font-size: 20px; margin-bottom: 16px; }
    h1 { margin-bottom: 6px; } p.muted { margin-bottom: 22px; }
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
  /** Where to go afterwards (the query), only ever inside this site. */
  readonly next = input<string>();
  readonly setup = computed(() => !!this.auth.status()?.setup);
  readonly title = computed(() => this.setup() ? 'Create the admin account' : 'Sign in');
  readonly initial = computed(() => (this.auth.status()?.site ?? '?').slice(0, 1).toUpperCase());

  constructor() { if (!this.auth.status()) this.auth.load().then(s => { if (s.user) this.router.navigateByUrl(this.target()); }); }

  private target() { const n = this.next() ?? ''; return /^\/(?![/\\])/.test(n) ? n : '/'; }

  async submit() {
    this.busy.set(true);
    try {
      const first = this.setup();
      await this.auth.signIn(await (first ? this.api.setup : this.api.login)(this.username.trim(), this.password));
      // A new site has nothing to read yet: the first step is connecting an assistant.
      this.router.navigateByUrl(first && !this.next() ? '/connect' : this.target());
    } catch (e) { this.toasts.bad(e); } finally { this.busy.set(false); }
  }
}
