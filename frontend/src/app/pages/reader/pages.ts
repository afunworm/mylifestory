import type { Book, Chapter } from '../../core/api';

export type PageKind = 'cover' | 'endpaper' | 'title' | 'toc' | 'art' | 'text' | 'blank' | 'back';
/** One page of the book. `n` counts the pages of the same kind (of the same chapter); `index` is its place in the book. */
export interface Page { key: string; kind: PageKind; index: number; n: number; chapter?: Chapter }

/** Sizes in whole pixels, so that text columns and pages line up exactly. */
export interface Layout { spread: boolean; w: number; h: number; padX: number; padTop: number; textW: number; textH: number; font: number; line: number; tocRows: number }

const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));

/** The biggest book that fits the space: two pages side by side, or one on narrow and tall screens. */
export function layout(width: number, height: number, zoom: number): Layout {
  const spread = width >= 820 && width > height;
  const w = Math.floor(spread ? Math.min((width - 40) / 2, height / 1.4, 900) : Math.min(width - 12, height / 1.25, 900));
  const h = Math.floor(Math.min(height, w * (spread ? 1.42 : 1.8)));
  const padX = Math.round(w * 0.115), padTop = Math.round(h * 0.085);
  const font = Math.round(clamp(w * 0.034, 15, 24) * zoom), line = Math.round(font * 1.6);
  const textW = w - 2 * padX;
  const textH = Math.max(4, Math.floor((h - padTop - Math.round(h * 0.095)) / line)) * line;
  // A contents row is two lines high; the heading takes three rows on the first page.
  return { spread, w, h, padX, padTop, textW, textH, font, line, tocRows: Math.max(4, Math.floor(textH / (line * 2))) };
}

/** Chapters that have something to read. The others are only in the table of contents. */
export const started = (b: Book) => b.chapters.filter(c => c.words > 0);

/** Contents rows per page: the first has room for fewer, because of the heading. */
export const tocSlice = <T>(list: T[], n: number, rows: number) => (n === 0 ? list.slice(0, rows - 2) : list.slice(rows - 2 + (n - 1) * rows, rows - 2 + n * rows));

/**
 * All pages in order. In a spread, page 0 (the cover) is on the right, so odd pages are left-hand pages: every chapter opens with
 * its picture on the left and its text on the right, with a blank page before it when needed.
 */
export function paginate(b: Book, l: Layout, counts: ReadonlyMap<number, number>): Page[] {
  const pages: Page[] = [];
  const add = (kind: PageKind, n = 0, chapter?: Chapter) => pages.push({ key: `${kind}:${chapter?.id ?? 0}:${n}`, kind, n, chapter, index: pages.length });
  const leftNext = () => { if (l.spread && pages.length % 2 === 0) add('blank', pages.length); };
  add('cover');
  if (l.spread) add('endpaper');
  add('title');
  const rest = Math.max(0, b.chapters.length - (l.tocRows - 2));
  for (let n = 0; n <= Math.ceil(rest / l.tocRows); n++) add('toc', n);
  for (const c of started(b)) {
    leftNext();
    if (l.spread || c.cover.image) add('art', 0, c);
    for (let n = 0; n < (counts.get(c.id) ?? 1); n++) add('text', n, c);
  }
  leftNext();
  add('back');
  return pages;
}

/** Where a remembered page is now. When it's gone (the text got shorter), the nearest earlier page of the same chapter; else the start. */
export function locate(pages: Page[], key: string): number {
  const i = pages.findIndex(p => p.key === key);
  if (i >= 0) return i;
  const [, chapter] = key.split(':');
  return chapter === '0' ? 0 : pages.reduce((at, p) => (String(p.chapter?.id) === chapter ? p.index : at), 0);
}
