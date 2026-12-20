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
          <h2>Who can read the book</h2><div class="sub">People with an account can always read it.</div>
          <div class="field"><label for="access">Access</label>
            <select id="access" [(ngModel)]="s.bookAccess"><option value="members">Only people with an account</option><option value="password">Anyone with the password</option><option value="public">Everyone</option></select></div>
          @if (s.bookAccess === 'password') {
            <div class="field"><label for="bp">Book password</label><input id="bp" type="password" autocomplete="new-password" [(ngModel)]="s.bookPassword" [placeholder]="s.bookPasswordSaved ? 'Saved. Type to change it' : 'Choose a password'" />
              <div class="hint">At least 4 characters. Changing it locks the book for everyone who used the old one.</div></div>
          }
        </div>
        <div class="card">
          <h2>Cover pictures</h2><div class="sub">An image service that makes covers for chapters and the book. Optional: the assistant can also draw covers itself.</div>
          <label class="switch"><input type="checkbox" [(ngModel)]="s.autoCovers" /><span></span> Make a cover when a chapter is done</label>
          <div class="field"><label for="ik">API key</label><input id="ik" type="password" autocomplete="off" [(ngModel)]="s.imageApiKey" [placeholder]="s.imageApiKeySaved ? 'Saved. Type to change it' : 'No key yet'" /><div class="hint">Kept encrypted. Each picture is billed to this key. The chapter's title and its summary (or first lines) are sent to the service.</div></div>
          <div class="field"><label for="iu">API address</label><input id="iu" [(ngModel)]="s.imageApiUrl" /><div class="hint">OpenAI, or any service with the same /images/generations API. Default https://api.openai.com/v1.</div></div>
          <div class="field"><label for="im">Model</label><input id="im" [(ngModel)]="s.imageModel" /><div class="hint">Default gpt-image-2.</div></div>
          <div class="field"><label for="is">Size</label><input id="is" [(ngModel)]="s.imageSize" /><div class="hint">Portrait works best. Default 1024x1536.</div></div>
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
