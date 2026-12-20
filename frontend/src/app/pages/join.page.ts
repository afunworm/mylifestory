import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { Toasts } from '../../wormkit/angular';
import { Api, Role } from '../core/api';
import { Auth } from '../core/auth';

/** An invite link (/join#token): choose a username and password. */
@Component({
  selector: 'cb-join',
  imports: [FormsModule, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="wrap">
      @if (problem()) {
        <div class="card"><h1>This link doesn't work</h1><p class="muted">{{ problem() }}</p><a class="btn" routerLink="/">To the book</a></div>
      } @else if (role()) {
        <form class="card" (ngSubmit)="submit()">
          <h1>You're invited</h1>
          <p class="muted">Make an account for {{ auth.status()?.site }}. {{ role() === 'reader' ? 'You can read the book, also while it is being written.' : 'You can read the book and connect an assistant that writes it.' }}</p>
          <div class="field"><label for="u">Username</label><input id="u" name="u" [(ngModel)]="username" autocomplete="username" required autofocus /></div>
          <div class="field"><label for="p">Password</label><input id="p" name="p" type="password" [(ngModel)]="password" autocomplete="new-password" required /><div class="hint">At least 10 characters.</div></div>
          <button class="primary block" [disabled]="busy()">@if (busy()) {<span class="spinner"></span>} Create my account</button>
        </form>
      } @else { <span class="spinner"></span> }
    </div>`,
  styles: [`.wrap { min-height: 100vh; display: grid; place-items: center; padding: 20px; } .card { width: 100%; max-width: 400px; padding: 30px; } h1 { margin-bottom: 6px; } p.muted { margin-bottom: 22px; }`],
})
export class JoinPage {
  readonly auth = inject(Auth);
  private api = inject(Api);
  private router = inject(Router);
  private toasts = inject(Toasts);
  private token = inject(ActivatedRoute).snapshot.fragment ?? '';
  username = '';
  password = '';
  readonly role = signal<Role | null>(null);
  readonly problem = signal('');
  readonly busy = signal(false);

  constructor() {
    if (!this.auth.status()) void this.auth.load().catch(() => undefined);
    this.api.invitation(this.token).then(i => this.role.set(i.role), e => this.problem.set(e.message));
  }

  async submit() {
    this.busy.set(true);
    try { await this.auth.signIn(await this.api.join(this.token, this.username.trim(), this.password)); await this.router.navigateByUrl('/'); }
    catch (e) { this.toasts.bad(e); } finally { this.busy.set(false); }
  }
}
