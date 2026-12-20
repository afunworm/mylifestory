import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Dialogs, Icon, Toasts } from '../../../wormkit/angular';
import { Api, CoverKind, CoverPhotos, SiteSettings } from '../../core/api';
import { Auth } from '../../core/auth';

/** Site settings (admins). New settings: add them to SettingsService on the server, to SiteSettings in core/api.ts, and a field here. */
@Component({
  selector: 'cb-settings',
  imports: [FormsModule, Icon],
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
          <label class="switch"><input type="checkbox" [(ngModel)]="s.darkMode" /><span></span> Dark mode</label>
          <div class="field"><div class="hint">On: everyone picks light or dark. Off: the site and the book are always light.</div></div>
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
          <h2>Writing instructions</h2><div class="sub">What the assistant is told before it writes: what to read first, the tone, the point of view, words to avoid.</div>
          <div class="field"><label for="wi">Instructions</label><textarea id="wi" rows="10" maxlength="6000" [(ngModel)]="s.writingInstructions"></textarea>
            <div class="hint">Sent when an assistant connects, and each time it opens the book, so changes count from then on. Readers never see them. Empty it and save to get the original back.</div></div>
        </div>
        <div class="card">
          <h2>Pictures</h2><div class="sub">An image service that makes covers, and pictures in the text. Optional: the assistant can also draw them itself.</div>
          <label class="switch"><input type="checkbox" [(ngModel)]="s.autoCovers" /><span></span> Make a cover when a chapter is done</label>
          <div class="field"><label for="ip">Image service</label><select id="ip" [ngModel]="s.imageProvider" (ngModelChange)="provider($event)"><option value="gemini">Google Gemini (Nano Banana)</option><option value="openai">OpenAI, or a service with the same API</option></select></div>
          <div class="field"><label for="ik">API key</label><input id="ik" type="password" autocomplete="off" [(ngModel)]="s.imageApiKey" [placeholder]="s.imageApiKeySaved ? 'Saved. Type to change it' : 'No key yet'" /><div class="hint">Kept encrypted. Each picture is billed to this key. The text of the chapter, the instructions and the reference photos below are sent to the service.</div></div>
          <div class="field"><label for="iu">API address</label><input id="iu" [(ngModel)]="s.imageApiUrl" [placeholder]="defaults[s.imageProvider].url" /><div class="hint">Leave empty for the usual one.</div></div>
          <div class="field"><label for="im">Model</label><input id="im" [(ngModel)]="s.imageModel" [placeholder]="defaults[s.imageProvider].model" /><div class="hint">{{ defaults[s.imageProvider].modelHint }}</div></div>
          <div class="field"><label for="is">Size</label><input id="is" [(ngModel)]="s.imageSize" [placeholder]="defaults[s.imageProvider].size" /><div class="hint">{{ defaults[s.imageProvider].sizeHint }}</div></div>
        </div>
        @for (k of kinds; track k.kind) {
          <div class="card">
            <h2>{{ k.title }}</h2><div class="sub">{{ k.sub }}</div>
            <div class="field"><label [for]="k.field">Default instructions</label><textarea [id]="k.field" rows="6" maxlength="6000" [(ngModel)]="s[k.field]"></textarea>
              <div class="hint">{{ k.hint }} Empty it and save to get the original back.</div></div>
            <div class="field"><label>Reference photos</label>
              <div class="photos">
                @for (p of photos()?.[k.kind]; track p.id) { <div class="photo"><img [src]="p.image" alt="Reference photo" /><button class="icon sm" (click)="removePhoto(p.id)" aria-label="Remove this photo" title="Remove"><wk-icon name="x" [size]="14" /></button></div> }
                <label class="add" [class.busy]="uploading()">@if (uploading() === k.kind) { <span class="spinner"></span> } @else { <wk-icon name="plus" /> }
                  <input type="file" accept="image/png,image/jpeg,image/webp" multiple [disabled]="!!uploading()" (change)="addPhotos(k.kind, $any($event.target))" [attr.aria-label]="'Add photos: ' + k.title" /></label>
              </div>
              <div class="hint">Sent along each time, e.g. for a style or a character's face. Say in the instructions what they are for. Up to 8; PNG, JPEG or WebP. Saved at once.</div></div>
          </div>
        }
        <div class="card">
          <h2>Empty the book</h2><div class="sub">Start over: deletes every chapter, all covers and pictures, the title and the other details, for good. People, notes, settings, cover instructions and reference photos stay.</div>
          <button class="danger" [disabled]="emptying()" (click)="empty()">@if (emptying()) {<span class="spinner"></span>} Empty the book…</button>
        </div>
      } @else { <div class="row"><span class="spinner"></span> Loading…</div> }
    </div>`,
  styles: [`
    .photos { display: flex; flex-wrap: wrap; gap: 10px; }
    .photo, .add { position: relative; width: 92px; height: 92px; border-radius: var(--radius-sm); overflow: hidden; border: 1px solid var(--line2); }
    .photo img { width: 100%; height: 100%; object-fit: cover; display: block; } .photo button { position: absolute; top: 4px; right: 4px; }
    .add { display: grid; place-items: center; margin: 0; border-style: dashed; color: var(--muted); cursor: pointer; } .add:hover, .add:focus-within { border-color: var(--accent); color: var(--accent); } .add.busy { cursor: default; }
    .add input { position: absolute; inset: 0; opacity: 0; width: 100%; height: 100%; cursor: inherit; }
  `],
})
export class SettingsPage {
  private api = inject(Api);
  private auth = inject(Auth);
  private toasts = inject(Toasts);
  private dialogs = inject(Dialogs);
  readonly s = signal<SiteSettings | null>(null);
  readonly busy = signal(false);
  readonly photos = signal<CoverPhotos | null>(null);
  readonly emptying = signal(false);
  /** Which photos are on their way. */
  readonly uploading = signal<CoverKind | ''>('');
  readonly defaults = {
    gemini: { url: 'https://generativelanguage.googleapis.com/v1beta', model: 'gemini-3.1-flash-image', modelHint: 'Empty: gemini-3.1-flash-image, which is Nano Banana 2.', size: '1K', sizeHint: '512, 1K, 2K or 4K. Covers are always portrait, 2:3. Bigger costs more. Empty: 1K.' },
    openai: { url: 'https://api.openai.com/v1', model: 'gpt-image-2.6-sunburst', modelHint: 'Empty: gpt-image-2.6-sunburst.', size: '1024x1536', sizeHint: 'Portrait works best. Empty: 1024x1536.' },
  };
  readonly kinds = [
    { kind: 'book', field: 'bookCoverPrompt', title: 'The cover of the book', sub: 'What the image service is always told when it makes the book cover.', hint: 'The title and author are printed over the picture, so it needs no text. The book\'s details are added by themselves.' },
    { kind: 'chapter', field: 'chapterCoverPrompt', title: 'Chapter covers', sub: 'What it is always told when it makes the picture that opens a chapter.', hint: 'The assistant that wrote the chapter says what to show; when it doesn\'t, the image service reads the chapter and chooses.' },
    { kind: 'picture', field: 'picturePrompt', title: 'Pictures in the text', sub: 'What it is always told when it makes a picture between paragraphs.', hint: 'The assistant adds these when you ask for one, and says what to show, where, and in which shape.' },
  ] as const;

  constructor() {
    this.api.coverPhotos().then(p => this.photos.set(p), e => this.toasts.bad(e));
    this.api.settings().then(s => this.s.set(s), e => this.toasts.bad(e));
  }

  /** Another service: the key, address, model and size of the old one mean nothing there (the server drops them too). */
  provider(p: SiteSettings['imageProvider']) { this.s.update(s => s && { ...s, imageProvider: p, imageApiKey: '', imageApiKeySaved: false, imageApiUrl: '', imageModel: '', imageSize: '' }); }

  async addPhotos(kind: CoverKind, input: HTMLInputElement) {
    const files = Array.from(input.files ?? []);
    input.value = '';
    this.uploading.set(kind);
    try { for (const f of files) this.photos.set(await this.api.addCoverPhoto(kind, f)); } catch (e) { this.toasts.bad(e); } finally { this.uploading.set(''); }
  }
  async removePhoto(id: number) { try { this.photos.set(await this.api.removeCoverPhoto(id)); } catch (e) { this.toasts.bad(e); } }

  async empty() {
    const typed = await this.dialogs.prompt('Empty the book?', 'Type EMPTY to go on', '', { ok: 'Delete everything in it', text: "All chapters, covers and pictures are deleted. This can't be undone, and there is no copy." });
    if (typed === null) return;
    if (typed.trim().toUpperCase() !== 'EMPTY') { this.toasts.info('Nothing was deleted'); return; }
    this.emptying.set(true);
    try { await this.api.emptyBook(); this.toasts.ok('The book is empty'); } catch (e) { this.toasts.bad(e); } finally { this.emptying.set(false); }
  }

  async save() {
    const s = this.s(); if (!s) return;
    this.busy.set(true);
    try { this.s.set(await this.api.saveSettings(s)); await this.auth.load(); this.toasts.ok('Settings saved'); }
    catch (e) { this.toasts.bad(e); } finally { this.busy.set(false); }
  }
}
