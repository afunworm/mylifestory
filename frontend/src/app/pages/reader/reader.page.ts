import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, HostListener, afterRenderEffect, computed, effect, inject, signal, untracked, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { Dialogs, Icon, Theme, Toasts } from '../../../wormkit/angular';
import { Auth } from '../../core/auth';
import { BookStore } from '../../core/book-store';
import { BookPage, Flow, GAP } from './page';
import { Page, layout, locate, paginate, started } from './pages';
import { Turning } from './turning';

const PLACE = 'cb-place', ZOOM = 'cb-zoom', NOT_FULL = 'cb-not-full';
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
        <button class="ghost icon sm" [class.on]="nav()" (click)="toggleNav()" title="Chapters and pages (C)" aria-label="Chapters and pages" [attr.aria-expanded]="nav()"><wk-icon name="list" /></button>
        <span class="ellipsis name">{{ store.book()?.title }}</span>
        @if (writing(); as w) {
          <button class="ghost sm live" [class.on]="follow()" (click)="toggleFollow()" [attr.aria-pressed]="follow()" [title]="follow() ? 'Stop turning pages by itself' : 'Turn the pages as they are written'"><span class="dotlive"></span><span class="lbl">{{ follow() ? 'Following' : 'Follow' }} chapter {{ w.number }}</span></button>
        }
        <span class="spacer"></span>
        <button class="ghost icon sm" (click)="resize(-.1)" [disabled]="zoom() <= .8" title="Smaller text" aria-label="Smaller text"><span class="a">A</span></button>
        <button class="ghost icon sm" (click)="resize(.1)" [disabled]="zoom() >= 1.5" title="Larger text" aria-label="Larger text"><span class="a big">A</span></button>
        @if (auth.darkMode()) { <button class="ghost icon sm" (click)="theme.toggle()" title="Day or night" aria-label="Day or night"><wk-icon [name]="theme.isDark() ? 'sun' : 'moon'" /></button> }
        <button class="ghost icon sm" (click)="toggleFull()" [title]="full() ? 'Leave full screen (F)' : 'Full screen (F)'" [attr.aria-label]="full() ? 'Leave full screen' : 'Full screen'"><wk-icon [name]="full() ? 'minimize' : 'maximize'" /></button>
        @if (auth.user()) { <a class="btn ghost icon sm" [routerLink]="auth.canWrite() ? '/connect' : '/account'" title="Manage" aria-label="Manage"><wk-icon name="settings" /></a> }
        @else { <a class="btn ghost sm" routerLink="/login">Sign in</a> }
      </header>

      @if (nav() && store.book(); as b) {
        <div class="nav-back" (click)="nav.set(false)"></div>
        <aside class="nav" role="dialog" aria-label="Chapters and pages" (keydown.escape)="nav.set(false); $event.stopPropagation()">
          <div class="jump">
            <button class="ghost icon sm" (click)="jump(0)" [disabled]="view() <= 0" title="First page (Home)" aria-label="First page"><wk-icon name="chevrons-left" /></button>
            <form (ngSubmit)="jump(pageNo() - 1)">
              <label for="pg" class="muted small">Page</label>
              <input id="pg" name="pg" type="number" min="1" [max]="last() + 1" [ngModel]="pageNo()" (ngModelChange)="pageNo.set(+$event || 1)" (focus)="$any($event.target).select()" />
              <span class="muted small">of {{ last() + 1 }}</span>
              <button class="sm">Go</button>
            </form>
            <button class="ghost icon sm" (click)="jump(last())" [disabled]="view() >= last()" title="Last page (End)" aria-label="Last page"><wk-icon name="chevrons-right" /></button>
          </div>
          <div class="rows">
            <button class="row" (click)="pick('toc:0:0')"><span class="no"></span><span class="t">Contents</span><span class="pg">{{ pageAt('toc:0:0') }}</span></button>
            @for (c of b.chapters; track c.id) {
              <button class="row" [class.here]="here() === c.id" [disabled]="!where().has(c.id)" (click)="pick('text:' + c.id + ':0')">
                <span class="no">{{ c.number }}</span><span class="t ellipsis">{{ c.title || 'Chapter ' + c.number }}</span>
                <span class="pg">@if (where().has(c.id)) { {{ pageAt('text:' + c.id + ':0') }} } @else { not yet }</span>
              </button>
            }
          </div>
        </aside>
      }

      <main #stage [class.grab]="edge()" [class.dragging]="dragging()" (click)="press($event)" (pointerdown)="down($event)" (mousedown)="edge() && $event.preventDefault()"
        (pointermove)="move($event)" (pointerup)="up($event)" (pointercancel)="up($event)" (pointerleave)="leave()">
        @if (store.book(); as b) {
          <div class="measure" aria-hidden="true" #measure>
            @for (c of chapters(); track c.id) { <cb-flow [l]="l()" [chapter]="c" [html]="html(c.id)" [attr.data-id]="c.id" /> }
          </div>
          @if (measured()) {
            <div class="book" [class.spread]="l().spread" [style.width.px]="l().w * (l().spread ? 2 : 1)" [style.height.px]="l().h" [style.transform]="slide()">
              @if (l().spread && under().left; as p) { <div class="slot l" [style.--stack.px]="stack(p)"><cb-page [page]="p" [book]="b" [l]="l()" [html]="html(p.chapter?.id)" [where]="where()" (open)="openChapter($event)" /></div> }
              @if (under().right; as p) { <div class="slot r" [style.--stack.px]="stack(p)"><cb-page [page]="p" [book]="b" [l]="l()" [html]="html(p.chapter?.id)" [where]="where()" (open)="openChapter($event)" /></div> }
              @if (leaf(); as f) {
                <div class="leaf" aria-hidden="true">
                  @if (f.board) {
                    <div class="board" [style.transform]="'rotateY(' + turning.angle() + 'deg)'">
                      <div class="face">@if (f.front; as p) { <cb-page [page]="p" [book]="b" [l]="l()" [html]="html(p.chapter?.id)" [where]="where()" /> }</div>
                      <div class="face rear">@if (f.back; as p) { <cb-page [page]="p" [book]="b" [l]="l()" [html]="html(p.chapter?.id)" [where]="where()" /> }</div>
                    </div>
                  } @else {
                    <div class="sheet" [style.clip-path]="turning.fold()?.stay">@if (f.front; as p) { <cb-page [page]="p" [book]="b" [l]="l()" [html]="html(p.chapter?.id)" [where]="where()" /> }</div>
                    @if (turning.fold(); as o) {
                      <div class="sheet" [style.clip-path]="o.gone" [style.opacity]="turning.shade()"><i class="strip cast" [style.width.px]="turning.bend() * 1.3" [style.transform]="o.cast"></i></div>
                      <div class="sheet lifted" [style.opacity]="turning.shade()"><div class="sheet paper" [style.transform]="o.back" [style.clip-path]="o.backClip"></div></div>
                      <div class="sheet paper" [style.transform]="o.back" [style.clip-path]="o.backClip">@if (f.back; as p) { <cb-page [page]="p" [book]="b" [l]="l()" [html]="html(p.chapter?.id)" [where]="where()" /> }</div>
                      <div class="sheet" [style.clip-path]="o.over" [style.opacity]="turning.shade()"><i class="strip curl" [style.width.px]="turning.bend()" [style.transform]="o.curl"></i></div>
                    }
                  }
                </div>
              }
            </div>
          }
          <!-- Turning works anywhere on a page; these make it plain. Outside the book, clear of the edge a page is pulled by. -->
          @if (measured()) {
            <button class="side prev" [style.--bw.px]="l().w * (l().spread ? 2 : 1)" [style.--shift.px]="rest()" [hidden]="view() <= 0" (click)="turn(-1)" aria-label="Previous page" title="Previous page"><wk-icon name="chevron-left" [size]="30" /></button>
            <button class="side next" [style.--bw.px]="l().w * (l().spread ? 2 : 1)" [style.--shift.px]="rest()" [hidden]="view() >= last()" (click)="turn(1)" aria-label="Next page" title="Next page"><wk-icon name="chevron-right" [size]="30" /></button>
          }
        } @else { <span class="spinner"></span> }
      </main>

      <footer>
        <button class="ghost icon" (click)="jump(0)" [disabled]="view() <= 0" title="First page (Home)" aria-label="First page"><wk-icon name="chevrons-left" /></button>
        <button class="ghost icon" (click)="go(view() - 1)" [disabled]="view() <= 0" aria-label="Previous page"><wk-icon name="chevron-left" /></button>
        <input type="range" min="0" [max]="last()" [value]="view()" (change)="jump(+$any($event.target).value)" aria-label="Place in the book" />
        <button class="ghost icon" (click)="go(view() + 1)" [disabled]="view() >= last()" aria-label="Next page"><wk-icon name="chevron-right" /></button>
        <button class="ghost icon" (click)="jump(last())" [disabled]="view() >= last()" title="Last page (End)" aria-label="Last page"><wk-icon name="chevrons-right" /></button>
        <span class="muted small pos">@if (store.state() === 'ready' && !store.live()) { Reconnecting… } @else { {{ view() + 1 }} / {{ last() + 1 }} }</span>
        <span class="faint small ver">v{{ auth.status()?.version }}</span>
      </footer>
    }`,
  styles: [`
    :host { position: relative; display: flex; flex-direction: column; height: 100dvh; overflow: hidden; background: radial-gradient(ellipse at 50% 40%, var(--surface2), var(--bg) 70%); }
    /* a page in the air may pass over the bars, never past the window (:host) */
    header, footer { display: flex; align-items: center; gap: 6px; padding: 8px 14px; flex: none; }
    .name { font-family: var(--serif); font-size: 15px; color: var(--ink2); min-width: 0; }
    .a { font: 600 13px/1 var(--serif); } .a.big { font-size: 20px; }
    .live { gap: 8px; } .live.on { background: var(--accent-soft); color: var(--accent); }
    footer { justify-content: center; } footer input { width: min(420px, 45vw); accent-color: var(--accent); }
    .pos { min-width: 92px; } .ver { position: absolute; right: 16px; }

    main { flex: 1; min-height: 0; position: relative; display: grid; place-items: center; margin: 12px 0; touch-action: pan-y pinch-zoom; }
    /* centred with margins, not a transform: the kit's pressed button sets its own transform, which would undo the centring */
    .side { position: absolute; z-index: 2; top: 0; bottom: 0; margin: auto 0; height: min(60%, 420px); width: 52px; display: grid; place-items: center; padding: 0;
      background: color-mix(in srgb, var(--surface2) 45%, transparent); border: 1px solid color-mix(in srgb, var(--line2) 60%, transparent); border-radius: 14px;
      color: var(--ink2); backdrop-filter: blur(6px); opacity: .75; transition: opacity .2s, background .2s; }
    .side:hover, .side:focus-visible { opacity: 1; background: color-mix(in srgb, var(--surface2) 80%, transparent); color: var(--ink); }
    .side[hidden] { display: none; }
    /* beside the book when there is room, else over its outer edge */
    .side.prev { left: max(6px, calc(50% + var(--shift) - var(--bw) / 2 - 96px)); } .side.next { right: max(6px, calc(50% - var(--shift) - var(--bw) / 2 - 96px)); }
    @media (max-width: 720px) { .side { width: 34px; height: 30%; opacity: .5; } }
    :host(.full:not(.awake)) .side:not(:focus-visible) { opacity: 0; }
    main.grab { cursor: grab; } main.dragging { cursor: grabbing; user-select: none; }
    /* full screen: the book gets all the room; the bars come back over it when the pointer moves or a button in them has the focus */
    :host(.full) header, :host(.full) footer { position: absolute; left: 0; right: 0; z-index: 5; background: var(--glass); backdrop-filter: blur(12px); transition: opacity .25s, transform .25s; }
    :host(.full) header { top: 0; } :host(.full) footer { bottom: 0; } :host(.full) main { margin: 14px 0; }
    :host(.full:not(.awake)) header:not(:focus-within) { opacity: 0; transform: translateY(-100%); } :host(.full:not(.awake)) footer:not(:focus-within) { opacity: 0; transform: translateY(100%); }
    :host(.full:not(.awake)) main:not(.grab) { cursor: none; }
    header .on { background: var(--accent-soft); color: var(--accent); }
    /* chapters and pages: a small panel over the book, under the contents button */
    .nav-back { position: absolute; inset: 0; z-index: 6; }
    .nav { position: absolute; z-index: 7; top: 50px; left: 10px; width: min(360px, calc(100% - 20px)); max-height: calc(100% - 120px); display: flex; flex-direction: column;
      background: var(--glass); backdrop-filter: blur(14px); border: 1px solid var(--line); border-radius: var(--radius); box-shadow: var(--shadow-lg); }
    .jump { display: flex; align-items: center; gap: 4px; padding: 8px; border-bottom: 1px solid var(--line); }
    .jump form { flex: 1; display: flex; align-items: center; justify-content: center; gap: 6px; }
    .jump input { width: 64px; padding: 4px 6px; text-align: center; }
    .rows { overflow-y: auto; padding: 4px; }
    .row { display: flex; align-items: baseline; gap: 10px; width: 100%; padding: 8px 10px; background: none; border: 0; border-radius: var(--radius-sm); text-align: left; font: 15px/1.3 var(--serif); color: var(--ink); }
    .row:hover:not(:disabled) { background: var(--surface2); } .row.here { background: var(--accent-soft); color: var(--accent); }
    .row:disabled { opacity: .5; }
    .row .no { min-width: 1.6em; text-align: right; color: var(--muted); font-size: 13px; } .row .t { flex: 1; min-width: 0; }
    .row .pg { color: var(--muted); font: 12px var(--font); font-variant-numeric: tabular-nums; }
    .measure { position: absolute; left: 0; top: 0; visibility: hidden; pointer-events: none; height: 0; width: 0; overflow: hidden; }
    .measure cb-flow { font-size: var(--fs); }
    .book { position: relative; }
    .slot { position: absolute; top: 0; bottom: 0; right: 0; width: 100%; box-shadow: 0 18px 40px rgba(0, 0, 0, .35); border-radius: 4px; }
    .spread .slot { width: 50%; } .slot.l { right: auto; left: 0; }
    /* the edges of the pages before and after this one */
    .slot::before { content: ''; position: absolute; top: 3px; bottom: 3px; width: var(--stack); background: repeating-linear-gradient(to right, var(--paper-edge) 0 1px, var(--paper) 1px 3px); }
    .slot.r::before { left: 100%; border-radius: 0 3px 3px 0; } .slot.l::before { right: 100%; border-radius: 3px 0 0 3px; }

    .leaf { position: absolute; top: 0; bottom: 0; right: 0; width: 100%; pointer-events: none; perspective: 2400px; perspective-origin: 0 50%; }
    .spread .leaf { width: 50%; }
    .board { position: absolute; inset: 0; transform-origin: left center; transform-style: preserve-3d; will-change: transform; }
    .face { position: absolute; inset: 0; backface-visibility: hidden; background: var(--paper); border-radius: 0 4px 4px 0; overflow: hidden; }
    .rear { transform: rotateY(180deg); border-radius: 4px 0 0 4px; }
    .sheet { position: absolute; inset: 0; transform-origin: 0 0; will-change: clip-path, transform; } .paper { background: var(--paper); }
    .lifted { filter: drop-shadow(0 6px 14px rgba(0, 0, 0, .42)); }
    /* light on the paper: strips laid along the crease (see fold.ts) */
    .strip { position: absolute; left: 0; top: -3000px; height: 6000px; transform-origin: 0 3000px; }
    .cast { background: linear-gradient(to right, rgba(30, 18, 6, .5), rgba(30, 18, 6, .16) 40%, transparent); }
    .curl { background: linear-gradient(to right, rgba(30, 18, 6, .34), var(--paper-shine) 16%, transparent 36%, rgba(30, 18, 6, .2) 62%, rgba(30, 18, 6, .05) 86%, transparent); }

    .gate { margin: auto; width: calc(100% - 32px); max-width: 380px; padding: 30px; }
    .gate wk-icon { color: var(--accent); } .gate h1 { margin: 12px 0 6px; } .gate p.muted { margin-bottom: 20px; } .gate .alt { margin: 16px 0 0 !important; text-align: center; }
    @media (max-width: 720px) { header { padding: 6px 8px; gap: 2px; } .ver, .live .lbl { display: none; } footer { padding: 4px 8px 8px; } .pos { min-width: 70px; } }
  `],
  host: { '[style.--fs.px]': 'l().font', '[class.full]': 'full()', '[class.awake]': 'awake() || nav()', '(pointermove)': 'wake()', '(pointerdown)': 'wake()', '(document:fullscreenchange)': 'fullChanged()' },
})
export class ReaderPage {
  readonly store = inject(BookStore);
  readonly auth = inject(Auth);
  readonly theme = inject(Theme);
  private toasts = inject(Toasts);
  private dialogs = inject(Dialogs);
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

  /** The leaf in the air, if any. */
  readonly turning = new Turning(() => this.l());

  /** The pages lying flat; while a leaf is in the air, what shows on either side of it. */
  readonly under = computed(() => {
    const t = this.turning.now(), spread = this.l().spread;
    return { left: spread ? this.open(t ? t.a : this.view()).left : undefined, right: this.open(t ? t.b : this.view()).right };
  });
  readonly leaf = computed(() => {
    const t = this.turning.now();
    return t && { board: t.board, front: this.open(t.a).right, back: this.l().spread ? this.open(t.b).left : undefined };
  });
  /** Pixels from the middle: a closed book, only its cover (or back) showing, lies in the middle too. */
  private readonly shift = computed(() => {
    const t = this.turning.now();
    return t ? this.at(t.a) + (this.at(t.b) - this.at(t.a)) * this.turning.part() : this.at(this.view());
  });
  private at(v: number) { const w = this.l().w; return !this.l().spread ? 0 : v === 0 ? -w / 2 : v === this.last() ? w / 2 : 0; }
  /** Where the book lies when no page moves: the side buttons stay put while a corner is lifted or a page turns. */
  readonly rest = computed(() => this.at(this.view()));
  readonly slide = computed(() => (this.shift() ? `translateX(${this.shift().toFixed(1)}px)` : 'none'));

  readonly full = signal(false);
  /** In full screen: the bars show. */
  readonly awake = signal(true);
  private dozing?: ReturnType<typeof setTimeout>;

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
    inject(DestroyRef).onDestroy(() => { seen.disconnect(); clearTimeout(this.dozing); this.turning.stop(); if (this.offering) this.dialogs.current()?.resolve(false); if (document.fullscreenElement) void document.exitFullscreen(); });
    // Once the book can be read: after its password, if it has one.
    const offer = effect(() => { if (this.store.state() === 'ready') { offer.destroy(); untracked(() => void this.offerFull()); } });
    // A leaf can't stay in the air when the book changes size.
    effect(() => { this.size(); this.zoom(); untracked(() => this.turning.stop()); });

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

  /** Turns to a view (one leaf, however far it is), held by its bottom corner or its top one. */
  go(to: number, top = false) {
    const from = this.view();
    to = Math.max(0, Math.min(this.last(), to));
    if (to === from || !this.settleAt(to)) return;
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) this.turning.stop(); else this.turning.run(from, to, this.last(), top);
  }
  /** Remembers a view as the reader's place. */
  private settleAt(view: number) {
    const o = this.open(view), at = [o.left, o.right].find(p => p && p.kind !== 'blank' && p.kind !== 'endpaper') ?? o.right ?? o.left;
    if (at) { this.place.set(at.key); save(PLACE, at.key); }
    return !!at;
  }
  goKey(key: string) { this.go(this.viewOf(locate(this.pages(), key))); }

  /* ---------- chapters and pages: the panel under the contents button ---------- */

  readonly nav = signal(false);
  /** The page box in the panel, counted like the footer (from 1). */
  readonly pageNo = signal(1);
  /** The chapter open now, if any. */
  readonly here = computed(() => { const o = this.open(this.view()); return (o.right?.chapter ?? o.left?.chapter)?.id; });
  pageAt(key: string) { return this.viewOf(locate(this.pages(), key)) + 1; }
  toggleNav() { this.pageNo.set(this.view() + 1); this.nav.update(n => !n); }
  /** A jump chosen by the reader, who then reads at their own pace. */
  jump(view: number) { this.nav.set(false); this.follow.set(false); this.go(view); }
  pick(key: string) { this.jump(this.viewOf(locate(this.pages(), key))); }
  openChapter(id: number) { this.follow.set(false); this.goKey(`text:${id}:0`); }
  toggleFollow() { this.follow.update(f => !f); }
  resize(by: number) { const z = Math.round((this.zoom() + by) * 10) / 10; this.zoom.set(z); save(ZOOM, String(z)); }

  /* ---------- turning by hand: click a side, pull a page over by its edge, swipe, or use the keyboard ---------- */

  /** The mouse is on the outer edge of a page: it can be pulled from there (1 = the next page, -1 = the one before). */
  readonly edge = signal<0 | 1 | -1>(0);
  readonly dragging = signal(false);
  private grab?: { id: number; x: number; y: number; dir: 0 | 1 | -1; top: boolean; mouse: boolean; lastX: number; lastT: number; speed: number };
  private dragged = 0;

  /** The pointer, from the spine and the top of the book. */
  private local(e: PointerEvent | MouseEvent) {
    const r = this.stage()!.nativeElement.getBoundingClientRect(), l = this.l();
    return { x: e.clientX - (r.left + r.width / 2 + this.shift()) + (l.spread ? 0 : l.w / 2), y: e.clientY - (r.top + (r.height - l.h) / 2) };
  }
  private can(dir: number) { const v = this.view() + dir; return v >= 0 && v <= this.last(); }

  down(e: PointerEvent) {
    const mouse = e.pointerType === 'mouse';
    this.grab = undefined;
    if (!e.isPrimary || e.button !== 0 || (e.target as HTMLElement).closest('button, a') || (mouse && !this.edge())) return;
    this.grab = { id: e.pointerId, x: e.clientX, y: e.clientY, dir: mouse ? this.edge() : 0, top: this.local(e).y < this.l().h / 2, mouse, lastX: e.clientX, lastT: e.timeStamp, speed: 0 };
  }

  move(e: PointerEvent) {
    const g = this.grab;
    if (!g) { if (e.pointerType === 'mouse' && !e.buttons) this.hover(e); return; }
    if (e.pointerId !== g.id) return;
    const dx = e.clientX - g.x, dy = e.clientY - g.y;
    if (!this.dragging()) {
      if (Math.abs(dx) < 8 || Math.abs(dx) < Math.abs(dy)) return;
      g.dir ||= dx < 0 ? 1 : -1;
      if (!this.can(g.dir) || !getSelection()?.isCollapsed) { this.grab = undefined; return; }
      this.dragging.set(true); this.follow.set(false);
      this.stage()!.nativeElement.setPointerCapture(g.id);
    }
    const dt = e.timeStamp - g.lastT;
    if (dt > 0) { g.speed = (e.clientX - g.lastX) / dt; g.lastX = e.clientX; g.lastT = e.timeStamp; }
    const v = this.view(), reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
    // A finger starts anywhere on the page, so it gets the corner over with half the way. A finger's corner also lifts a little by itself.
    if (!reduced) this.turning.hold(v, v + g.dir, this.last(), g.top, dx * (g.mouse ? 1 : 2), g.mouse ? dy : dy * 0.6 + (g.top ? 1 : -1) * Math.min(60, Math.abs(dx) * 0.4));
  }

  up(e: PointerEvent) {
    const g = this.grab;
    this.grab = undefined;
    if (!g || !this.dragging()) return;
    this.dragging.set(false); this.dragged = e.timeStamp;
    const v = this.view(), way = -(e.clientX - g.x) * g.dir * (g.mouse ? 1 : 2), fast = -g.speed * g.dir;
    // Far enough, or a flick; unless it was going back at the end.
    if (e.type !== 'pointercancel' && fast > -0.2 && (way > this.l().w * 0.6 || fast > 0.45)) this.go(v + g.dir, g.top);
    else this.turning.drop(g.dir || 1);
  }

  /** The mouse near a corner lifts it a little, to show that it can be turned. */
  private hover(e: PointerEvent) {
    // Over the side buttons nothing lifts: it would slide the book, and the buttons with it, from under the pointer.
    if ((e.target as HTMLElement).closest('button')) { this.edge.set(0); this.leave(); return; }
    const l = this.l(), p = this.local(e), on = p.y > -12 && p.y < l.h + 12, left = l.spread ? -l.w : 0, zone = l.w * 0.1;
    const dir = on && p.x > l.w - zone && p.x < l.w + 24 && this.can(1) ? 1 : on && p.x < left + zone && p.x > left - 24 && this.can(-1) ? -1 : 0;
    this.edge.set(dir);
    const top = p.y < l.h / 2, corner = dir && Math.min(Math.abs(p.y), Math.abs(l.h - p.y)) < l.h * 0.16;
    if (corner && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      if (this.peeking || !this.turning.now()) { this.peeking = dir; const v = this.view(); this.turning.peek(v, v + dir, this.last(), top); }
    } else this.leave();
  }
  private peeking: 0 | 1 | -1 = 0;
  leave() { if (this.peeking && !this.dragging()) this.turning.drop(this.peeking); this.peeking = 0; }

  press(e: MouseEvent) {
    const el = e.target as HTMLElement, link = el.closest('a');
    if (link) { if (link.target !== '_blank') { e.preventDefault(); window.open(link.href, '_blank', 'noopener'); } return; }
    // Not when choosing text, pressing something on the page, or at the end of a pull (which also counts as a click).
    if (el.closest('button') || !getSelection()?.isCollapsed || e.timeStamp - this.dragged < 400) return;
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    this.turn(e.clientX > r.left + r.width / 2 ? 1 : -1, this.local(e).y < this.l().h / 2);
  }

  /* ---------- full screen ---------- */

  private offering = false;
  /** Browsers only go full screen after a click or a key, so a page that has just loaded can only ask. After a no, not again in this tab. */
  private async offerFull() {
    try { if (sessionStorage.getItem(NOT_FULL)) return; } catch { /* private mode */ }
    if (document.fullscreenElement || matchMedia('(display-mode: fullscreen)').matches) return;
    this.offering = true;
    const how = matchMedia('(pointer: coarse)').matches ? 'To leave, tap the page and use the button at the top right.' : 'Press F or Esc to leave it again.';
    const yes = await this.dialogs.confirm('Read in full screen?', `The book gets the whole screen. ${how}`, { ok: 'Full screen', cancel: 'Not now' });
    this.offering = false;
    if (yes) { if (!this.full()) void this.toggleFull(); } else try { sessionStorage.setItem(NOT_FULL, '1'); } catch { /* private mode */ }
  }

  async toggleFull() {
    const on = !this.full();
    // Phones that only allow it for videos still get the book without the bars.
    this.full.set(on); this.wake();
    try { if (on) await document.documentElement.requestFullscreen(); else if (document.fullscreenElement) await document.exitFullscreen(); } catch { /* not allowed here */ }
  }
  /** Also left with Esc, or by the browser itself. */
  fullChanged() { this.full.set(!!document.fullscreenElement); this.wake(); }
  wake() {
    this.awake.set(true); clearTimeout(this.dozing);
    if (this.full()) this.dozing = setTimeout(() => this.awake.set(false), 2500);
  }

  @HostListener('document:keydown', ['$event']) key(e: KeyboardEvent) {
    if (this.dialogs.current() || (e.target as HTMLElement).closest('input, textarea') || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === 'ArrowRight' || e.key === 'PageDown') this.turn(1);
    else if (e.key === 'ArrowLeft' || e.key === 'PageUp') this.turn(-1);
    else if (e.key === 'Home') this.jump(0);
    else if (e.key === 'End') this.jump(this.last());
    else if (e.key === 'c' || e.key === 'C') this.toggleNav();
    else if (e.key === 'f' || e.key === 'F') void this.toggleFull();
    else if (e.key === 'Escape' && this.nav()) this.nav.set(false);
    else if (e.key === 'Escape' && this.full()) void this.toggleFull();
  }
  /** Turning by hand means reading at your own pace. */
  turn(by: number, top = false) { this.peeking = 0; this.follow.set(false); this.go(this.view() + by, top); }

  async unlock() {
    this.busy.set(true);
    try { await this.store.unlock(this.password); this.password = ''; } catch (e) { this.toasts.bad(e); } finally { this.busy.set(false); }
  }
}
