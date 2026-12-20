import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Dialogs, Icon, Modal, Toasts, copy } from '../../../wormkit/angular';
import { Api, Invite, People, Person, Role } from '../../core/api';
import { Auth } from '../../core/auth';

/** Who has an account, what they may do, and invite links. */
@Component({
  selector: 'cb-people',
  imports: [DatePipe, FormsModule, Icon, Modal],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="page narrow">
      <div class="page-head"><h1>People<div class="sub">Readers read. Editors can also connect an assistant that writes. Admins can do everything.</div></h1>
        <button class="primary" (click)="start()"><wk-icon name="plus" [size]="16" /> Invite</button></div>
      @if (data(); as d) {
        <div class="tbl-wrap"><table class="tbl"><thead><tr><th>Name</th><th>Role</th><th>Since</th><th></th></tr></thead><tbody>
          @for (p of d.people; track p.id) {
            <tr><td>{{ p.displayName }} @if (p.disabled) { <span class="chip">off</span> }</td>
              <td>@if (p.id === auth.user()?.id) { {{ p.role }} (you) } @else { <select [ngModel]="p.role" (ngModelChange)="update(p, { role: $event })" [attr.aria-label]="'Role of ' + p.displayName">@for (r of roles; track r) { <option [value]="r">{{ r }}</option> }</select> }</td>
              <td>{{ p.createdAt | date }}</td>
              <td class="nowrap">@if (p.id !== auth.user()?.id) { <button class="ghost sm" (click)="update(p, { disabled: !p.disabled })">{{ p.disabled ? 'Turn on' : 'Turn off' }}</button><button class="ghost sm" (click)="remove(p)">Remove</button> }</td></tr>
          }
        </tbody></table></div>
        @if (d.invites.length) {
          <h2 class="open">Open invites</h2>
          <div class="tbl-wrap"><table class="tbl"><thead><tr><th>For</th><th>Role</th><th>Works until</th><th></th></tr></thead><tbody>
            @for (i of d.invites; track i.id) { <tr><td>{{ i.note || 'Someone' }}</td><td>{{ i.role }}</td><td>{{ i.expiresAt | date: 'medium' }}</td><td><button class="ghost sm" (click)="withdraw(i)">Withdraw</button></td></tr> }
          </tbody></table></div>
        }
      } @else { <div class="row"><span class="spinner"></span> Loading…</div> }
    </div>
    @if (inviting()) {
      <wk-modal title="Invite someone" sub="They get a link to make their own account." (close)="inviting.set(false)">
        @if (link()) {
          <div class="code">{{ link() }}<button class="ghost icon sm copy" (click)="copyLink()" aria-label="Copy"><wk-icon name="copy" [size]="15" /></button></div>
          <div class="hint top">Send them this link. It works once, for 7 days, and isn't shown again.</div>
        } @else {
          <div class="field"><label for="role">They can</label><select id="role" [(ngModel)]="role"><option value="reader">Read the book (reader)</option><option value="editor">Read, and connect an assistant that writes (editor)</option><option value="admin">Do everything, also invite people (admin)</option></select></div>
          <div class="field"><label for="note">Who is it for?</label><input id="note" [(ngModel)]="note" placeholder="Optional, only admins see it" /></div>
        }
        <div foot>@if (link()) { <button class="primary" (click)="inviting.set(false)">Done</button> } @else { <button (click)="inviting.set(false)">Cancel</button><button class="primary" [disabled]="busy()" (click)="invite()">Make the link</button> }</div>
      </wk-modal>
    }`,
  styles: [`.open { margin: 28px 0 12px; } .top { margin-top: 10px; color: var(--muted); font-size: 13px; } td select { width: auto; }`],
})
export class PeoplePage {
  readonly auth = inject(Auth);
  private api = inject(Api);
  private toasts = inject(Toasts);
  private dialogs = inject(Dialogs);
  readonly roles: Role[] = ['reader', 'editor', 'admin'];
  readonly data = signal<People | null>(null);
  readonly inviting = signal(false);
  readonly link = signal('');
  readonly busy = signal(false);
  role: Role = 'reader';
  note = '';

  constructor() { void this.run(() => this.api.people()); }
  private async run(fn: () => Promise<People>, done?: string) { try { this.data.set(await fn()); if (done) this.toasts.ok(done); } catch (e) { this.toasts.bad(e); } }

  start() { this.link.set(''); this.role = 'reader'; this.note = ''; this.inviting.set(true); }
  async invite() {
    this.busy.set(true);
    try { this.link.set((await this.api.invite(this.role, this.note)).link); await this.run(() => this.api.people()); } catch (e) { this.toasts.bad(e); } finally { this.busy.set(false); }
  }
  copyLink() { void copy(this.link(), this.toasts); }
  async update(p: Person, patch: { role?: Role; disabled?: boolean }) { await this.run(() => this.api.updatePerson(p.id, patch), 'Saved'); }
  async remove(p: Person) {
    if (await this.dialogs.confirm(`Remove ${p.displayName}?`, 'Their account and connected apps are deleted. The book stays as it is.', { ok: 'Remove', danger: true })) await this.run(() => this.api.removePerson(p.id), 'Removed');
  }
  async withdraw(i: Invite) { await this.run(() => this.api.removeInvite(i.id), 'The link no longer works'); }
}
