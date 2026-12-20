import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, HostListener, afterRenderEffect, computed, effect, inject, signal, untracked, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { Icon, Theme, Toasts } from '../../../wormkit/angular';
import { Auth } from '../../core/auth';
import { BookStore } from '../../core/book-store';
import { BookPage, Flow, GAP } from './page';
import { Page, layout, locate, paginate, started } from './pages';

const FLIP_MS = 720;
const PLACE = 'cb-place', ZOOM = 'cb-zoom';
const load = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
const save = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* private mode */ } };

/**
 * The book. It is laid out in "views": what is open at once (two pages, or one on a phone). The reader's place is kept as the key of a
 * page (chapter + page in it), so it stays put when chapters before it grow, while the text is being written.
 */
@Component({
  selector: 'cb-reader',
  imports: [FormsModule, RouterLink, Icon, BookPage, Flow],
  providers: [BookStore],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (store.state() === 'locked') {
      <form class="gate card" (ngSubmit)="unlock()">
        <wk-icon name="lock" [size]="26" />
        <h1>{{ auth.status()?.site }}</h1>
        <p class="muted">This book is private. Enter its password to read.</p>
        <div class="field"><label for="p">Password</label><input id="p" name="p" type="password" [(ngModel)]="password" autocomplete="current-password" required autofocus /></div>
        <button class="primary block" [disabled]="busy()">@if (busy()) {<span class="spinner"></span>} Open the book</button>
        <p class="muted small alt">Have an account? <a routerLink="/login">Sign in</a></p>
      </form>
    } @else {
      <header>
        <button class="ghost icon sm" (click)="goKey('toc:0:0')" title="Contents" aria-label="Contents"><wk-icon name="list" /></button>
        <span class="ellipsis name">{{ store.book()?.title }}</span>
        @if (writing(); as w) {
          <button class="ghost sm live" [class.on]="follow()" (click)="toggleFollow()" [attr.aria-pressed]="follow()" [title]="follow() ? 'Stop turning pages by itself' : 'Turn the pages as they are written'"><span class="dotlive"></span><span class="lbl">{{ follow() ? 'Following' : 'Follow' }} chapter {{ w.number }}</span></button>
        }
        <span class="spacer"></span>
        <button class="ghost icon sm" (click)="resize(-.1)" [disabled]="zoom() <= .8" title="Smaller text" aria-label="Smaller text"><span class="a">A</span></button>
        <button class="ghost icon sm" (click)="resize(.1)" [disabled]="zoom() >= 1.5" title="Larger text" aria-label="Larger text"><span class="a big">A</span></button>
        <button class="ghost icon sm" (click)="theme.toggle()" title="Day or night" aria-label="Day or night"><wk-icon [name]="theme.isDark() ? 'sun' : 'moon'" /></button>
        @if (auth.user()) { <a class="btn ghost icon sm" [routerLink]="auth.canWrite() ? '/connect' : '/account'" title="Manage" aria-label="Manage"><wk-icon name="settings" /></a> }
        @else { <a class="btn ghost sm" routerLink="/login">Sign in</a> }
      </header>

      <main #stage (click)="press($event)" (touchstart)="touch($event)" (touchend)="swipe($event)">
        @if (store.book(); as b) {
          <div class="measure" aria-hidden="true" #measure>
            @for (c of chapters(); track c.id) { <cb-flow [l]="l()" [chapter]="c" [html]="html(c.id)" [attr.data-id]="c.id" /> }
          </div>
          @if (measured()) {
            <div class="book" [class.spread]="l().spread" [style.width.px]="l().w * (l().spread ? 2 : 1)" [style.height.px]="l().h" [style.transform]="slide()">
              @if (l().spread && under().left; as p) { <div class="slot l" [style.--stack.px]="stack(p)"><cb-page [page]="p" [book]="b" [l]="l()" [html]="html(p.chapter?.id)" [where]="where()" (open)="openChapter($event)" /></div> }
              @if (under().right; as p) { <div class="slot r" [style.--stack.px]="stack(p)"><cb-page [page]="p" [book]="b" [l]="l()" [html]="html(p.chapter?.id)" [where]="where()" (open)="openChapter($event)" /></div> }
              @if (leaf(); as f) {
                <div class="leaf" [class.back]="f.dir < 0" [style.animation-duration.ms]="flipMs" aria-hidden="true">
                  <div class="face">@if (f.front; as p) { <cb-page [page]="p" [book]="b" [l]="l()" [html]="html(p.chapter?.id)" [where]="where()" /> }</div>
                  <div class="face rear">@if (f.back; as p) { <cb-page [page]="p" [book]="b" [l]="l()" [html]="html(p.chapter?.id)" [where]="where()" /> }</div>
                </div>
              }
            </div>
          }
        } @else { <span class="spinner"></span> }
      </main>

      <footer>
        <button class="ghost icon" (click)="go(view() - 1)" [disabled]="view() <= 0" aria-label="Previous page"><wk-icon name="chevron-left" /></button>
        <input type="range" min="0" [max]="last()" [value]="view()" (change)="go(+$any($event.target).value)" aria-label="Place in the book" />
        <button class="ghost icon" (click)="go(view() + 1)" [disabled]="view() >= last()" aria-label="Next page"><wk-icon name="chevron-right" /></button>
        <span class="muted small pos">@if (store.state() === 'ready' && !store.live()) { Reconnecting… } @else { {{ view() + 1 }} / {{ last() + 1 }} }</span>
        <span class="faint small ver">v{{ auth.status()?.version }}</span>
      </footer>
    }`,
  styles: [`
    :host { display: flex; flex-direction: column; height: 100dvh; overflow: hidden; background: radial-gradient(ellipse at 50% 40%, var(--surface2), var(--bg) 70%); }
    /* a page in the air is nearer, so bigger than the book: it may pass over the bars, never past the window (:host) */
    header, footer { display: flex; align-items: center; gap: 6px; padding: 8px 14px; flex: none; }
    .name { font-family: var(--serif); font-size: 15px; color: var(--ink2); min-width: 0; }
    .a { font: 600 13px/1 var(--serif); } .a.big { font-size: 20px; }
    .live { gap: 8px; } .live.on { background: var(--accent-soft); color: var(--accent); }
    footer { justify-content: center; } footer input { width: min(420px, 45vw); accent-color: var(--accent); }
    .pos { min-width: 92px; } .ver { position: absolute; right: 16px; }

    main { flex: 1; min-height: 0; position: relative; display: grid; place-items: center; margin: 12px 0; touch-action: pan-y pinch-zoom; perspective: 2400px; }
    .measure { position: absolute; left: 0; top: 0; visibility: hidden; pointer-events: none; height: 0; width: 0; overflow: hidden; }
    .measure cb-flow { font-size: var(--fs); }
    .book { position: relative; transform-style: preserve-3d; transition: transform .72s ease-in-out; }
    .slot { position: absolute; top: 0; bottom: 0; right: 0; width: 100%; box-shadow: 0 18px 40px rgba(0, 0, 0, .35); border-radius: 4px; }
    .spread .slot { width: 50%; } .slot.l { right: auto; left: 0; }
    /* the edges of the pages before and after this one */
    .slot::before { content: ''; position: absolute; top: 3px; bottom: 3px; width: var(--stack); background: repeating-linear-gradient(to right, var(--paper-edge) 0 1px, var(--paper) 1px 3px); }
    .slot.r::before { left: 100%; border-radius: 0 3px 3px 0; } .slot.l::before { right: 100%; border-radius: 3px 0 0 3px; }

    .leaf { position: absolute; top: 0; bottom: 0; right: 0; width: 100%; transform-origin: left center; transform-style: preserve-3d; animation: cb-turn ease-in-out both; pointer-events: none; }
    .spread .leaf { width: 50%; } .leaf.back { animation-direction: reverse; }
    .face { position: absolute; inset: 0; backface-visibility: hidden; background: var(--paper); border-radius: 0 4px 4px 0; overflow: hidden; }
    .rear { transform: rotateY(180deg); border-radius: 4px 0 0 4px; }
    @keyframes cb-turn { from { transform: rotateY(0); } to { transform: rotateY(-180deg); } }

    .gate { margin: auto; width: calc(100% - 32px); max-width: 380px; padding: 30px; }
    .gate wk-icon { color: var(--accent); } .gate h1 { margin: 12px 0 6px; } .gate p.muted { margin-bottom: 20px; } .gate .alt { margin: 16px 0 0 !important; text-align: center; }
    @media (max-width: 720px) { header { padding: 6px 8px; gap: 2px; } .ver, .live .lbl { display: none; } footer { padding: 4px 8px 8px; } .pos { min-width: 70px; } }
  `],
  host: { '[style.--fs.px]': 'l().font' },
})
export class ReaderPage {
  readonly store = inject(BookStore);
  readonly auth = inject(Auth);
  readonly theme = inject(Theme);
  private toasts = inject(Toasts);
  private router = inject(Router);

  private readonly stage = viewChild<ElementRef<HTMLElement>>('stage');
  private readonly measure = viewChild<ElementRef<HTMLElement>>('measure');
  private readonly size = signal({ w: 0, h: 0 });
  readonly zoom = signal(Math.min(1.5, Math.max(0.8, Number(load(ZOOM)) || 1)));
  readonly l = computed(() => layout(this.size().w, this.size().h, this.zoom()));

  readonly chapters = computed(() => { const b = this.store.book(); return b ? started(b) : []; });
  /** Chapter id → how many pages its text takes in this layout. */
  private readonly counts = signal<ReadonlyMap<number, number>>(new Map());
  readonly measured = computed(() => this.size().w > 0 && this.chapters().every(c => this.counts().has(c.id)));
  private readonly pages = computed(() => { const b = this.store.book(); return b ? paginate(b, this.l(), this.counts()) : []; });
  readonly where = computed(() => new Map(this.pages().filter(p => p.kind === 'text' && p.n === 0).map(p => [p.chapter!.id, p.index])));

  private readonly place = signal(load(PLACE) ?? 'cover:0:0');
  readonly view = computed(() => this.viewOf(locate(this.pages(), this.place())));
  readonly last = computed(() => this.viewOf(Math.max(0, this.pages().length - 1)));

  /** A page being turned, between two views. */
  private readonly flip = signal<{ from: number; to: number } | null>(null);
  private timer?: ReturnType<typeof setTimeout>;
  readonly flipMs = FLIP_MS;

  /** The pages lying flat (while one turns: what shows on either side of it). */
  readonly under = computed(() => {
    const f = this.flip(), spread = this.l().spread;
    if (!f) return this.open(this.view());
    const from = this.open(f.from), to = this.open(f.to), on = f.to > f.from;
    return spread ? { left: (on ? from : to).left, right: (on ? to : from).right } : { left: undefined, right: (on ? to : from).right };
  });
  readonly leaf = computed(() => {
    const f = this.flip();
    if (!f) return null;
    const [a, b] = f.to > f.from ? [f.from, f.to] : [f.to, f.from];
    return { dir: f.to - f.from, front: this.open(a).right, back: this.l().spread ? this.open(b).left : undefined };
  });
  /** A closed book lies in the middle: only its cover (or back) is there. */
  readonly slide = computed(() => {
    const v = this.flip()?.to ?? this.view();
    return !this.l().spread ? 'none' : `translateX(${v === 0 ? -this.l().w / 2 : v === this.last() ? this.l().w / 2 : 0}px)`;
  });

  readonly follow = signal(false);
  /** The chapter that changed last among those being written. */
  readonly writing = computed(() => this.chapters().filter(c => c.status === 'writing').sort((a, b) => b.rev - a.rev)[0]);

  password = '';
  readonly busy = signal(false);

  constructor() {
    if (!this.auth.status()) void this.auth.load().catch(e => this.toasts.bad(e));
    // Without an account there is nothing to see in a new or members-only book.
    effect(() => { const s = this.auth.status(); if (s && !s.user && (s.setup || (this.store.state() === 'locked' && s.bookAccess !== 'password'))) void this.router.navigateByUrl('/login'); });
    effect(() => { const t = this.store.book()?.title; if (t) document.title = t; });

    const seen = new ResizeObserver(([e]) => this.size.set({ w: Math.floor(e.contentRect.width), h: Math.floor(e.contentRect.height) }));
    effect(() => { const el = this.stage()?.nativeElement; seen.disconnect(); if (el) seen.observe(el); });
    inject(DestroyRef).onDestroy(() => { seen.disconnect(); clearTimeout(this.timer); });

    let measuredFor = '';
    afterRenderEffect(() => {
      const l = this.l(), box = this.measure()?.nativeElement;
      this.store.texts(); this.chapters();
      if (!box || !l.w) return;
      const next = new Map<number, number>();
      for (const el of Array.from(box.children) as HTMLElement[]) next.set(Number(el.dataset['id']), Math.max(1, Math.round((el.scrollWidth + GAP) / (l.textW + GAP))));
      untracked(() => {
        const old = this.counts(), sizes = `${l.textW}x${l.textH}/${l.font}`;
        // Another page or text size: stay at about the same sentence. New text in the same layout: stay on the same page.
        const [kind, id, n] = this.place().split(':'), was = old.get(+id), now = next.get(+id);
        if (kind === 'text' && measuredFor && measuredFor !== sizes && was && now) this.place.set(`text:${id}:${Math.min(now - 1, Math.round(+n * now / was))}`);
        measuredFor = sizes;
        if (next.size !== old.size || [...next].some(([k, v]) => old.get(k) !== v)) this.counts.set(next);
      });
    });

    effect(() => {
      const w = this.writing(), count = w && this.counts().get(w.id);
      if (this.follow() && w && count) untracked(() => this.goKey(`text:${w.id}:${count - 1}`));
    });
  }

  html(id?: number) { return (id && this.store.texts().get(id)?.html) || ''; }
  /** How thick the pages on this side look, in pixels. */
  stack(p: Page) { const n = this.pages().length; return Math.round(Math.min(10, 2 + n / 20) * (p.index % 2 && this.l().spread ? p.index : n - p.index) / n); }

  private viewOf(index: number) { return this.l().spread ? Math.ceil(index / 2) : index; }
  private open(v: number): { left?: Page; right?: Page } {
    const p = this.pages();
    return this.l().spread ? { left: p[2 * v - 1], right: p[2 * v] } : { right: p[v] };
  }

  /** Turns to a view (one leaf, however far it is). */
  go(to: number) {
    const from = this.view();
    to = Math.max(0, Math.min(this.last(), to));
    if (to === from) return;
    const o = this.open(to), at = [o.left, o.right].find(p => p && p.kind !== 'blank' && p.kind !== 'endpaper') ?? o.right ?? o.left;
    if (!at) return;
    clearTimeout(this.timer);
    this.place.set(at.key); save(PLACE, at.key);
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) { this.flip.set(null); return; }
    // Turning again while a page is in the air: start over from here, so the animation runs again.
    this.flip.set(null);
    requestAnimationFrame(() => { this.flip.set({ from, to }); this.timer = setTimeout(() => this.flip.set(null), FLIP_MS); });
  }
  goKey(key: string) { this.go(this.viewOf(locate(this.pages(), key))); }
  openChapter(id: number) { this.follow.set(false); this.goKey(`text:${id}:0`); }
  toggleFollow() { this.follow.update(f => !f); }
  resize(by: number) { const z = Math.round((this.zoom() + by) * 10) / 10; this.zoom.set(z); save(ZOOM, String(z)); }

  /* ---------- turning by hand: click a side, swipe, or use the keyboard ---------- */

  private start?: { x: number; y: number };
  private swiped = 0;
  touch(e: TouchEvent) { this.start = e.touches.length === 1 ? { x: e.touches[0].clientX, y: e.touches[0].clientY } : undefined; }
  swipe(e: TouchEvent) {
    const t = e.changedTouches[0], dx = this.start ? t.clientX - this.start.x : 0, dy = this.start ? t.clientY - this.start.y : 0;
    if (Math.abs(dx) < 40 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
    this.swiped = e.timeStamp;
    this.turn(dx < 0 ? 1 : -1);
  }
  press(e: MouseEvent) {
    const el = e.target as HTMLElement, link = el.closest('a');
    if (link) { if (link.target !== '_blank') { e.preventDefault(); window.open(link.href, '_blank', 'noopener'); } return; }
    // Not when choosing text, pressing something on the page, or right after a swipe (which also counts as a click).
    if (el.closest('button') || !getSelection()?.isCollapsed || e.timeStamp - this.swiped < 600) return;
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    this.turn(e.clientX > r.left + r.width / 2 ? 1 : -1);
  }
  @HostListener('document:keydown', ['$event']) key(e: KeyboardEvent) {
    if ((e.target as HTMLElement).closest('input, textarea') || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === 'ArrowRight' || e.key === 'PageDown') this.turn(1);
    else if (e.key === 'ArrowLeft' || e.key === 'PageUp') this.turn(-1);
    else if (e.key === 'Home') this.go(0);
    else if (e.key === 'End') this.go(this.last());
  }
  /** Turning by hand means reading at your own pace. */
  private turn(by: number) { this.follow.set(false); this.go(this.view() + by); }

  async unlock() {
    this.busy.set(true);
    try { await this.store.unlock(this.password); this.password = ''; } catch (e) { this.toasts.bad(e); } finally { this.busy.set(false); }
  }
}
