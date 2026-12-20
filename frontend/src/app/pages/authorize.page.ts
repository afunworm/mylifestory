import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { Icon, Toasts } from '../../wormkit/angular';
import { Api, AuthorizeRequest } from '../core/api';
import { Auth } from '../core/auth';

/** An app (the writing assistant) asks to connect: allow it or not. It was sent here with an OAuth request in the query. */
@Component({
  selector: 'cb-authorize',
  imports: [Icon, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="wrap"><div class="card">
      @if (!auth.canWrite()) { <h1>Your account can only read</h1><p class="muted">Ask an admin to make you an editor, then connect again.</p><a class="btn" routerLink="/">To the book</a> }
      @else if (problem()) { <h1>Can't connect this app</h1><p class="muted">{{ problem() }}</p><a class="btn" routerLink="/connect">How to connect</a> }
      @else if (app()) {
        <wk-icon name="plug" [size]="26" />
        <h1>Let {{ app()!.name }} write the book?</h1>
        <p class="muted">It can read, write and delete chapters{{ auth.isAdmin() ? ', and invite or remove people' : '' }}, as {{ auth.user()?.displayName }}. You'll go back to <b>{{ app()!.host }}</b>. Only go on if you just started this yourself.</p>
        <div class="row"><button class="primary" [disabled]="busy()" (click)="decide(true)">Allow</button><button [disabled]="busy()" (click)="decide(false)">Cancel</button></div>
        <p class="muted small end">You can disconnect it at any time on the Connect page.</p>
      } @else { <span class="spinner"></span> }
    </div></div>`,
  styles: [`.wrap { min-height: 100vh; display: grid; place-items: center; padding: 20px; } .card { width: 100%; max-width: 440px; padding: 30px; } wk-icon { color: var(--accent); } h1 { margin: 10px 0 8px; overflow-wrap: anywhere; } p.muted { margin-bottom: 22px; } p.end { margin: 18px 0 0; }`],
})
export class AuthorizePage {
  readonly auth = inject(Auth);
  private api = inject(Api);
  private toasts = inject(Toasts);
  private request = inject(ActivatedRoute).snapshot.queryParams as AuthorizeRequest;
  readonly app = signal<{ name: string; host: string } | null>(null);
  readonly problem = signal('');
  readonly busy = signal(false);

  constructor() { if (this.auth.canWrite()) this.api.checkApp(this.request).then(a => this.app.set(a), e => this.problem.set(e.message)); }

  async decide(allow: boolean) {
    this.busy.set(true);
    try { location.assign((await this.api.decideApp(this.request, allow)).redirect); } catch (e) { this.toasts.bad(e); this.busy.set(false); }
  }
}
