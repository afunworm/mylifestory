import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import type { Book, Chapter } from '../../core/api';
import { Layout, Page, tocSlice } from './pages';

/** The running text of a chapter. Measured once in full, then shown one column (= page) at a time. Styled in styles.scss. */
@Component({
  selector: 'cb-flow',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[style.width.px]': 'l().textW', '[style.height.px]': 'l().textH', '[style.--page-h.px]': 'l().textH', '[style.column-width.px]': 'l().textW', '[style.column-gap.px]': 'gap' },
  template: `
    <header><span>Chapter {{ chapter().number }}</span><h1>{{ chapter().title }}</h1></header>
    <div class="body" [innerHTML]="html()"></div>
    @if (chapter().status === 'writing') { <p class="more"><i></i> Still being written</p> }`,
})
export class Flow {
  readonly l = input.required<Layout>();
  readonly chapter = input.required<Chapter>();
  readonly html = input('');
  readonly gap = GAP;
}
export const GAP = 40;

/** One page of the book, front matter to back cover. */
@Component({
  selector: 'cb-page',
  imports: [Flow],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[class]': `'k-' + page().kind + (page().index % 2 ? ' left' : ' right')`, '[style.--pad.px]': 'l().padX', '[style.--top.px]': 'l().padTop', '[style.--fs.px]': 'l().font', '[style.--lh.px]': 'l().line' },
  template: `
    @switch (page().kind) {
      @case ('cover') {
        @if (book().cover.image) { <img [src]="book().cover.image" alt="" /> } @else { <div class="frame"></div> }
        <div class="on-cover" [class.over]="book().cover.image"><h1>{{ book().title }}</h1>@if (book().subtitle) { <p>{{ book().subtitle }}</p> }<b>{{ book().author }}</b></div>
      }
      @case ('title') { <div class="center"><h1>{{ book().title }}</h1>@if (book().subtitle) { <p>{{ book().subtitle }}</p> }<hr /><b>{{ book().author }}</b></div> }
      @case ('toc') {
        <div class="sheet" [style.height.px]="l().textH">
          @if (page().n === 0) { <h2 [style.height.px]="l().line * 4">Contents</h2> }
          @for (c of toc(); track c.id) {
            <!-- Only the title opens the chapter: the rest of the row turns the page like any other spot, so a click meant to turn doesn't jump. -->
            <div class="toc" [class.later]="!c.words" [style.height.px]="l().line * 2">
              <i>{{ c.number }}</i>@if (c.words) { <button (click)="open.emit(c.id)">{{ c.title }}</button> } @else { <span>{{ c.title }}</span> }<u></u><em>{{ c.words ? where().get(c.id) : 'to come' }}</em></div>
          } @empty { <p class="none">The first chapter is still to be written. This page fills in by itself.</p> }
        </div>
      }
      @case ('art') {
        @if (page().chapter!.cover.image) { <img [src]="page().chapter!.cover.image" [alt]="'Cover of chapter ' + page().chapter!.number" /> }
        @else { <div class="center plate"><span>{{ page().chapter!.number }}</span>@if (page().chapter!.cover.state === 'generating') { <p>The picture for this chapter is being made</p> }</div> }
      }
      @case ('text') {
        <div class="running">{{ page().index % 2 ? book().title : page().chapter!.title }}</div>
        <div class="window" [style.width.px]="l().textW" [style.height.px]="l().textH">
          <cb-flow [l]="l()" [chapter]="page().chapter!" [html]="html()" [style.transform]="shift()" />
        </div>
      }
      @case ('back') { <div class="frame"></div><div class="on-cover back"><p>{{ book().description }}</p></div> }
    }
    @if (page().kind === 'text' || page().kind === 'toc') { <div class="no">{{ page().index }}</div> }`,
  styles: [`
    :host { position: absolute; inset: 0; overflow: hidden; background: var(--paper); color: var(--paper-ink); font: var(--fs)/var(--lh) var(--serif); container-type: size; }
    :host(.left) { border-radius: 4px 0 0 4px; } :host(.right) { border-radius: 0 4px 4px 0; }
    /* the fold: pages get darker towards the spine */
    :host::after { content: ''; position: absolute; inset: 0; pointer-events: none; }
    :host(.left)::after { background: linear-gradient(to left, rgba(40, 25, 10, .26), rgba(40, 25, 10, .07) 5%, transparent 14%); }
    :host(.right)::after { background: linear-gradient(to right, rgba(40, 25, 10, .26), rgba(40, 25, 10, .07) 5%, transparent 14%); }
    h1, h2 { font-family: var(--serif); font-weight: 600; letter-spacing: 0; color: inherit; text-wrap: balance; overflow-wrap: anywhere; }
    img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }

    :host(.k-cover), :host(.k-back) { background: linear-gradient(120deg, #5b2f1c, #7a4227 45%, #4b2415); color: #f3e2c4; }
    :host(.k-endpaper) { background: repeating-linear-gradient(45deg, #a9683f 0 2px, #a0603a 2px 9px); }
    .frame { position: absolute; inset: 5cqw; border: 2px solid rgba(243, 214, 160, .55); outline: 1px solid rgba(243, 214, 160, .3); outline-offset: -8px; border-radius: 3px; }
    .on-cover { position: absolute; inset: 0; padding: 16cqh 12cqw 11cqh; display: flex; flex-direction: column; align-items: center; text-align: center; }
    .on-cover h1 { font-size: 10cqw; line-height: 1.15; display: -webkit-box; -webkit-line-clamp: 5; -webkit-box-orient: vertical; overflow: hidden; }
    .on-cover p { font-size: 4.2cqw; line-height: 1.5; font-style: italic; margin: 3cqh 0 0; opacity: .92; }
    .on-cover b { margin-top: auto; font-size: 4.4cqw; font-weight: 500; letter-spacing: .08em; }
    .on-cover.over { color: #fff; text-shadow: 0 2px 14px rgba(0, 0, 0, .65); background: linear-gradient(rgba(0, 0, 0, .55), transparent 45%, transparent 65%, rgba(0, 0, 0, .6)); }
    .on-cover.back { justify-content: center; } .on-cover.back p { font-style: normal; font-size: 3.8cqw; white-space: pre-line; max-height: 70cqh; overflow: hidden; }

    .center { position: absolute; inset: 0; padding: 12cqw; display: flex; flex-direction: column; align-items: center; justify-content: center; text-align: center; }
    .center h1 { font-size: 8.5cqw; line-height: 1.2; } .center p { font-style: italic; margin: 2cqh 0 0; color: var(--paper-muted); }
    .center hr { width: 18cqw; border: 0; border-top: 1px solid currentColor; opacity: .4; margin: 5cqh 0; } .center b { font-weight: 500; letter-spacing: .06em; }
    .plate span { font-size: 42cqw; line-height: 1; color: var(--paper-ink); opacity: .12; }

    .sheet { position: absolute; left: var(--pad); right: var(--pad); top: var(--top); }
    h2 { margin: 0; text-align: center; font-size: 1.5em; line-height: 2.4; }
    .toc { box-sizing: border-box; width: 100%; display: flex; align-items: baseline; gap: 8px; }
    .toc i { width: 1.6em; color: var(--paper-muted); font-style: normal; flex: none; }
    .toc button, .toc span { all: unset; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .toc button { cursor: pointer; } .toc button:hover { text-decoration: underline; } .toc button:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; border-radius: 3px; }
    .toc u { flex: 1; min-width: 12px; border-bottom: 1.5px dotted var(--paper-muted); opacity: .6; text-decoration: none; } .toc em { font-style: normal; flex: none; }
    .toc.later { color: var(--paper-muted); } .toc.later em { font-style: italic; font-size: .85em; }
    .none { text-align: center; color: var(--paper-muted); font-style: italic; }

    .window { position: absolute; left: var(--pad); top: var(--top); overflow: hidden; }
    .running { position: absolute; top: calc(var(--top) * .42); left: var(--pad); right: var(--pad); text-align: center; font-size: .74em; line-height: 1.4; letter-spacing: .05em; color: var(--paper-muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .no { position: absolute; bottom: 2.6cqh; left: 0; right: 0; text-align: center; font-size: .78em; line-height: 1.4; color: var(--paper-muted); }
  `],
})
export class BookPage {
  readonly page = input.required<Page>();
  readonly book = input.required<Book>();
  readonly l = input.required<Layout>();
  readonly html = input('');
  /** Chapter id → the number of its first page, for the contents. */
  readonly where = input<ReadonlyMap<number, number>>(new Map());
  readonly open = output<number>();
  readonly toc = computed(() => tocSlice(this.book().chapters, this.page().n, this.l().tocRows));
  readonly shift = computed(() => `translateX(${-this.page().n * (this.l().textW + GAP)}px)`);
}
