import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Dialogs, Icon, Toasts } from '../../wormkit/angular';
import { Api, Note } from '../core/api';
import { shrinkPhoto } from '../core/photo';

const MAX_PHOTOS = 12;

/** Text and photos for the assistant to write from. They only reach the book when the assistant puts them there. */
@Component({
  selector: 'cb-notes',
  imports: [DatePipe, FormsModule, Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="page narrow">
      <div class="page-head"><h1>Notes<div class="sub">Tell the story in your own words and add photos. The assistant reads them, looks at the photos and writes the chapter.</div></h1></div>
      <div class="card">
        <h2>New note</h2><div class="sub">Then ask the assistant, e.g. "Write the next chapter from my new note, with the photos in it."</div>
        <div class="field"><label for="text">What happened</label><textarea id="text" rows="8" maxlength="100000" [(ngModel)]="text" placeholder="We left before sunrise…"></textarea></div>
        @for (p of photos(); track p) {
          <div class="photo"><img [src]="p.data" alt="" />
            <textarea rows="3" maxlength="2000" [(ngModel)]="p.caption" placeholder="Who, where, what was going on (optional)" aria-label="About this photo"></textarea>
            <button class="ghost icon sm" (click)="drop(p)" aria-label="Remove this photo" title="Remove"><wk-icon name="x" [size]="15" /></button></div>
        }
        <div class="row wrap">
          <label class="pick" [class.busy]="reading()">@if (reading()) { <span class="spinner"></span> } @else { <wk-icon name="image" [size]="16" /> } Add photos
            <input type="file" accept="image/jpeg,image/png,image/webp" multiple [disabled]="reading() || saving()" (change)="pick($any($event.target))" /></label>
          <button class="primary" [disabled]="saving() || reading() || (!text().trim() && !photos().length)" (click)="add()">@if (saving()) {<span class="spinner"></span>} Save note</button>
        </div>
        <div class="muted small mt">Up to {{ max }} photos. They are made smaller first, and the place they were taken is left out. Everyone who can write sees your notes; readers don't.</div>
      </div>
      @if (list(); as l) {
        @for (n of l; track n.id) {
          <div class="card">
            <div class="row wrap top"><div class="muted small who">{{ n.author }} · {{ n.createdAt | date: 'medium' }}</div>
              <span class="chip" [class.accent]="!n.usedAt">{{ n.usedAt ? 'In the book' : 'Waiting' }}</span></div>
            @if (editing() === n.id) {
              <textarea rows="8" maxlength="100000" [(ngModel)]="draft" aria-label="The note"></textarea>
              <div class="row mt"><button class="primary sm" (click)="update(n, { text: draft() })">Save</button><button class="ghost sm" (click)="editing.set(0)">Cancel</button></div>
            } @else {
              @if (n.text) { <p class="text">{{ n.text }}</p> }
              @for (p of n.photos; track p.id) { <div class="photo"><a [href]="p.image" target="_blank" rel="noopener"><img [src]="p.image" [alt]="p.caption || 'Photo'" loading="lazy" /></a><p class="text">{{ p.caption }}</p></div> }
              <div class="row wrap mt">
                <button class="ghost sm" (click)="draft.set(n.text); editing.set(n.id)"><wk-icon name="edit" [size]="14" /> Edit</button>
                <button class="ghost sm" (click)="update(n, { used: !n.usedAt })">{{ n.usedAt ? 'Mark as waiting' : 'Mark as in the book' }}</button>
                <button class="ghost sm" (click)="remove(n)"><wk-icon name="trash" [size]="14" /> Delete</button>
              </div>
            }
          </div>
        } @empty { <div class="empty"><div class="big"><wk-icon name="note" [size]="26" /></div><h3>No notes yet</h3><p>Write the first one above. Rough is fine: the assistant does the polishing.</p></div> }
      } @else { <div class="row mt"><span class="spinner"></span> Loading…</div> }
    </div>`,
  styles: [`
    .mt { margin-top: 12px; }
    .who { flex: 1; }
    .text { white-space: pre-wrap; overflow-wrap: anywhere; margin: 10px 0 0; }
    .photo { display: flex; gap: 12px; align-items: flex-start; margin: 12px 0; }
    .photo img { width: 110px; height: 110px; object-fit: cover; display: block; border-radius: var(--radius-sm); border: 1px solid var(--line2); }
    .photo textarea { flex: 1; min-width: 0; } .photo .text { margin: 0; }
    .pick { position: relative; display: inline-flex; align-items: center; gap: 8px; margin: 0; padding: 8px 14px; border: 1px dashed var(--line2); border-radius: var(--radius-sm); cursor: pointer; }
    .pick:hover, .pick:focus-within { border-color: var(--accent); color: var(--accent); } .pick.busy { cursor: default; }
    .pick input { position: absolute; inset: 0; width: 100%; height: 100%; opacity: 0; cursor: inherit; }
  `],
})
export class NotesPage {
  private api = inject(Api);
  private toasts = inject(Toasts);
  private dialogs = inject(Dialogs);
  readonly max = MAX_PHOTOS;
  readonly list = signal<Note[] | null>(null);
  readonly text = signal('');
  readonly photos = signal<{ data: string; caption: string }[]>([]);
  readonly reading = signal(false);
  readonly saving = signal(false);
  /** The note being edited, and its text meanwhile. */
  readonly editing = signal(0);
  readonly draft = signal('');

  constructor() { this.api.notes().then(l => this.list.set(l), e => this.toasts.bad(e)); }

  async pick(input: HTMLInputElement) {
    const files = Array.from(input.files ?? []), room = MAX_PHOTOS - this.photos().length;
    input.value = '';
    if (files.length > room) this.toasts.warn(`Up to ${MAX_PHOTOS} photos in one note; the rest were left out`);
    this.reading.set(true);
    for (const f of files.slice(0, room)) {
      try { const data = await shrinkPhoto(f); this.photos.update(l => [...l, { data, caption: '' }]); } catch (e) { this.toasts.bad(e); }
    }
    this.reading.set(false);
  }
  drop(p: { data: string }) { this.photos.update(l => l.filter(x => x !== p)); }

  async add() {
    this.saving.set(true);
    try {
      this.list.set(await this.api.addNote(this.text(), this.photos()));
      this.text.set(''); this.photos.set([]);
      this.toasts.ok('Saved. Now ask the assistant to write from it');
    } catch (e) { this.toasts.bad(e); } finally { this.saving.set(false); }
  }
  async update(n: Note, p: { text?: string; used?: boolean }) {
    try { this.list.set(await this.api.updateNote(n.id, p)); this.editing.set(0); this.toasts.ok('Saved'); } catch (e) { this.toasts.bad(e); }
  }
  async remove(n: Note) {
    if (!await this.dialogs.confirm('Delete this note?', 'Its text and photos are deleted for good. What is already in the book stays.', { ok: 'Delete', danger: true })) return;
    try { this.list.set(await this.api.removeNote(n.id)); this.toasts.ok('Deleted'); } catch (e) { this.toasts.bad(e); }
  }
}
