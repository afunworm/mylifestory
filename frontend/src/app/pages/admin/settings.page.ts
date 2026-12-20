import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Toasts } from '../../../wormkit/angular';
import { Api, SiteSettings } from '../../core/api';
import { Auth } from '../../core/auth';

/** Site settings (admins). New settings: add them to SettingsService on the server, to SiteSettings in core/api.ts, and a field here. */
@Component({
  selector: 'cb-settings',
  imports: [FormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="page narrow">
      <div class="page-head"><h1>Settings<div class="sub">How this site is set up, for everyone.</div></h1>
        <button class="primary" (click)="save()" [disabled]="!s() || busy()">@if (busy()) {<span class="spinner"></span>} Save</button></div>
      @if (s(); as s) {
        <div class="card">
          <h2>Site</h2><div class="sub">Name, address and time.</div>
          <div class="field"><label for="name">Site name</label><input id="name" [(ngModel)]="s.siteName" /><div class="hint">Shown in the sidebar, the sign-in page and the API docs.</div></div>
          <div class="field"><label for="url">Site URL</label><input id="url" [(ngModel)]="s.siteUrl" placeholder="https://example.com" /><div class="hint">The public address, used for links. Empty: taken from each request.</div></div>
          <div class="field"><label for="tz">Time zone</label><input id="tz" [(ngModel)]="s.timezone" placeholder="Europe/Berlin" /><div class="hint">Times are shown and scheduled in this zone. Default UTC.</div></div>
        </div>
        <div class="card">
          <h2>Accounts</h2><div class="sub">Who can join.</div>
          <label class="switch"><input type="checkbox" [(ngModel)]="s.allowSignup" /><span></span> Anyone may create an account</label>
          <div class="field"><div class="hint">Off: only accounts you make exist (the default).</div></div>
        </div>
      } @else { <div class="row"><span class="spinner"></span> Loading…</div> }
    </div>`,
})
export class SettingsPage {
  private api = inject(Api);
  private auth = inject(Auth);
  private toasts = inject(Toasts);
  readonly s = signal<SiteSettings | null>(null);
  readonly busy = signal(false);

  constructor() { this.api.settings().then(s => this.s.set(s), e => this.toasts.bad(e)); }

  async save() {
    const s = this.s(); if (!s) return;
    this.busy.set(true);
    try { this.s.set(await this.api.saveSettings(s)); await this.auth.load(); this.toasts.ok('Settings saved'); }
    catch (e) { this.toasts.bad(e); } finally { this.busy.set(false); }
  }
}
