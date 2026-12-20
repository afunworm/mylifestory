import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { EventEmitter } from 'node:events';
import MarkdownIt from 'markdown-it';
import { DbService } from '../db/db.service';
import { clampStr, now } from '../common/util';

export type Status = 'planned' | 'writing' | 'done';
export const STATUSES: Status[] = ['planned', 'writing', 'done'];
export type CoverState = 'none' | 'generating' | 'ready' | 'failed';
/** `covers.owner` for the cover of the book itself (chapter ids start at 1). */
export const BOOK = 0;
const MAX_CHAPTER = 1_000_000;
/** Old versions kept per chapter; the oldest go first. */
const MAX_REVISIONS = 100;

export interface Cover { image: string; state: CoverState; error: string; prompt: string }
export type Shape = 'landscape' | 'portrait' | 'square';
export const SHAPES: Shape[] = ['landscape', 'portrait', 'square'];
/** A picture in the text of a chapter. */
export interface Picture extends Cover { id: number; chapter_id: number; shape: Shape }
export interface BookRow { title: string; subtitle: string; author: string; description: string; cover_style: string; rev: number }
export interface ChapterRow { id: number; position: number; title: string; summary: string; content: string; status: Status; rev: number; updated_at: string }
export interface RevisionRow { id: number; chapter_id: number; content: string; change: string; created_at: string }
export interface NewChapter { title?: unknown; summary?: unknown; content?: unknown; status?: unknown }

const NO_COVER: Cover = { image: '', state: 'none', error: '', prompt: '' };
/** A picture's line in the text. Only on a line of its own does it become a picture. */
const PICTURE_LINE = /^[ \t]*(!\[(?:\\.|[^\]\\\n])*\]\(picture:(\d+)\))[ \t]*$/gm;
const pictureIds = (s: string) => [...s.matchAll(PICTURE_LINE)].map(m => Number(m[2]));
export const withoutPictures = (s: string) => s.replace(PICTURE_LINE, '');
const words = (s: string) => (withoutPictures(s).match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu) ?? []).length;

/**
 * Markdown for the pages. HTML in the text is shown as text, and of pictures from elsewhere only their description is: readers'
 * browsers load nothing from other sites. The book's own pictures keep their place on the page while they are being made.
 */
const md = new MarkdownIt({ html: false, linkify: false, typographer: true, breaks: false });
const { escapeHtml } = md.utils;
md.renderer.rules.image = (t, i, o, env, self) => escapeHtml(self.renderInlineAsText(t[i].children ?? [], o, env));
md.core.ruler.push('pictures', state => {
  const { tokens } = state;
  for (let i = tokens.length - 2; i > 0; i--) {
    const only = tokens[i].type === 'inline' && tokens[i - 1].type === 'paragraph_open' && tokens[i].children?.length === 1 ? tokens[i].children![0] : null;
    const id = only?.type === 'image' ? /^picture:(\d+)$/.exec(String(only.attrGet('src')))?.[1] : undefined;
    if (!only || !id) continue;
    const p = (state.env.pictures as Picture[]).find(x => x.id === Number(id)), figure = new state.Token('html_block', '', 0);
    const caption = escapeHtml(md.renderer.renderInlineAsText(only.children ?? [], md.options, state.env));
    const inside = p?.image ? `<img src="/api/book/images/${p.image}" alt="${caption || 'Picture'}">` : p?.state === 'generating' ? '<div class="making">This picture is being made</div>' : '';
    if (inside) figure.content = `<figure class="${p!.shape}">${inside}${caption ? `<figcaption>${caption}</figcaption>` : ''}</figure>\n`;
    tokens.splice(i - 1, 3, figure);
  }
});

/** The book: its details, its chapters in order, and an event for every change. */
@Injectable()
export class BookService {
  /** 'change' (rev) after any change; 'done' (chapter id) when a chapter becomes done. */
  readonly events = new EventEmitter().setMaxListeners(0);
  constructor(private readonly dbs: DbService) {}

  /* ---------- reading ---------- */

  book(): BookRow { return this.dbs.get<BookRow>('SELECT * FROM book WHERE id = 1')!; }
  cover(owner: number): Cover { return this.dbs.get<Cover>('SELECT image, state, error, prompt FROM covers WHERE owner = ?', owner) ?? NO_COVER; }
  rows(): ChapterRow[] { return this.dbs.all<ChapterRow>('SELECT * FROM chapters ORDER BY position, id'); }

  chapter(id: unknown): ChapterRow {
    const row = this.dbs.get<ChapterRow>('SELECT * FROM chapters WHERE id = ?', Number(id) || 0);
    if (!row) throw new NotFoundException(`There is no chapter with id ${id}; the table of contents lists the ids`);
    return row;
  }

  /** The details and the table of contents, without the text. */
  outline() {
    const { title, subtitle, author, description, cover_style, rev } = this.book();
    return {
      rev, title, subtitle, author, description, coverStyle: cover_style, cover: this.cover(BOOK),
      chapters: this.rows().map((c, i) => ({
        id: c.id, number: i + 1, title: c.title, summary: c.summary, status: c.status, words: words(c.content), rev: c.rev, updatedAt: c.updated_at, cover: this.cover(c.id),
      })),
    };
  }

  html(id: number) { const c = this.chapter(id); return { id: c.id, rev: c.rev, html: md.render(c.content.replace(PICTURE_LINE, '\n$1\n'), { pictures: this.pictures(id) }) }; }

  pictures(chapterId: number): Picture[] { return this.dbs.all<Picture>('SELECT * FROM pictures WHERE chapter_id = ? ORDER BY id', chapterId); }
  picture(id: unknown): Picture {
    const p = this.dbs.get<Picture>('SELECT * FROM pictures WHERE id = ?', Number(id) || 0);
    if (!p) throw new NotFoundException(`There is no picture with id ${id}; get_chapter lists the pictures of a chapter`);
    return p;
  }
  /** For the writer: `placed` is false when the picture's line is no longer in the text. */
  pictureList(c: ChapterRow) {
    const placed = pictureIds(c.content);
    return this.pictures(c.id).map(({ chapter_id, image, ...p }) => ({ ...p, placed: placed.includes(p.id) }));
  }

  /** Earlier versions of a chapter's text, newest first, without the text. */
  revisions(chapterId: unknown) {
    return this.dbs.all<RevisionRow>('SELECT * FROM revisions WHERE chapter_id = ? ORDER BY id DESC', this.chapter(chapterId).id)
      .map(r => ({ revision_id: r.id, words: words(r.content), replacedAt: r.created_at, replacedBy: r.change }));
  }
  revision(id: unknown): RevisionRow {
    const r = this.dbs.get<RevisionRow>('SELECT * FROM revisions WHERE id = ?', Number(id) || 0);
    if (!r) throw new NotFoundException(`There is no revision with id ${id}; list_revisions lists those of a chapter`);
    return r;
  }

  search(query: unknown) {
    const q = clampStr(query, 200).toLowerCase();
    if (!q) throw new BadRequestException('What should I look for?');
    const hits: { chapter_id: number; number: number; title: string; excerpt: string }[] = [];
    this.rows().forEach((c, n) => {
      const text = c.content.toLowerCase();
      for (let i = text.indexOf(q), k = 0; i >= 0 && k < 5; i = text.indexOf(q, i + q.length), k++) {
        hits.push({ chapter_id: c.id, number: n + 1, title: c.title, excerpt: c.content.slice(Math.max(0, i - 120), i + q.length + 120).replace(/\s+/g, ' ') });
      }
    });
    return hits.slice(0, 40);
  }

  /* ---------- writing ---------- */

  updateBook(p: Record<string, unknown>) {
    const b = this.book();
    const val = (k: string, cur: string, max: number) => (p[k] === undefined ? cur : clampStr(p[k], max));
    this.dbs.run('UPDATE book SET title = ?, subtitle = ?, author = ?, description = ?, cover_style = ? WHERE id = 1',
      val('title', b.title, 200) || 'Untitled', val('subtitle', b.subtitle, 300), val('author', b.author, 200), val('description', b.description, 4000), val('cover_style', b.cover_style, 2000));
    this.changed();
  }

  /** Adds chapters at the end, or from place `at` (1 = first). */
  add(list: NewChapter[], at?: unknown): number[] {
    if (!Array.isArray(list) || !list.length) throw new BadRequestException('Give at least one chapter');
    const ids = this.dbs.tx(() => {
      const order = this.rows().map(c => c.id);
      const made = list.map(c => {
        const title = clampStr(c?.title, 200), content = this.text(c?.content ?? '');
        if (!title) throw new BadRequestException('Every chapter needs a title');
        const status = this.status(c.status ?? (content ? 'writing' : 'planned'), content);
        return { id: Number(this.dbs.run('INSERT INTO chapters (position, title, summary, content, status) VALUES (0, ?, ?, ?, ?)', title, clampStr(c.summary, 4000), content, status).lastInsertRowid), status };
      });
      order.splice(this.place(at, order.length + 1), 0, ...made.map(m => m.id));
      this.reorder(order);
      return made;
    });
    this.changed(...ids.map(m => m.id));
    for (const m of ids) if (m.status === 'done') this.events.emit('done', m.id);
    return ids.map(m => m.id);
  }

  updateChapter(id: unknown, p: { title?: unknown; summary?: unknown; status?: unknown; position?: unknown }) {
    const c = this.chapter(id);
    const title = p.title === undefined ? c.title : clampStr(p.title, 200);
    if (!title) throw new BadRequestException('A chapter needs a title');
    const status = p.status === undefined ? c.status : this.status(p.status, c.content);
    this.dbs.tx(() => {
      this.dbs.run('UPDATE chapters SET title = ?, summary = ?, status = ? WHERE id = ?', title, p.summary === undefined ? c.summary : clampStr(p.summary, 4000), status, c.id);
      if (p.position !== undefined) {
        const order = this.rows().map(r => r.id).filter(x => x !== c.id);
        order.splice(this.place(p.position, order.length + 1), 0, c.id);
        this.reorder(order);
      }
    });
    this.changed(c.id);
    if (status === 'done' && c.status !== 'done') this.events.emit('done', c.id);
  }

  /** Adds text at the end of a chapter (a new paragraph), or replaces all of it. */
  write(id: unknown, content: unknown, mode: unknown, done: boolean) {
    if (mode !== 'append' && mode !== 'replace') throw new BadRequestException('mode: append or replace');
    const c = this.chapter(id), add = this.text(content);
    if (!add.trim()) throw new BadRequestException('There is no text in content');
    this.save(c, mode === 'append' && c.content.trim() ? `${c.content.trimEnd()}\n\n${add.trimStart()}` : add, done ? 'done' : 'writing', mode === 'append' ? 'Text added at the end' : 'All of the text replaced');
  }

  /** Replaces one passage, which has to appear exactly once. A done chapter stays done. */
  edit(id: unknown, oldText: unknown, newText: unknown) {
    const c = this.chapter(id), find = String(oldText ?? '').replace(/\r\n?/g, '\n');
    const n = find ? c.content.split(find).length - 1 : 0;
    if (n !== 1) throw new BadRequestException(n ? `old_text appears ${n} times; include more of the text around it` : 'old_text is not in this chapter; read it with get_chapter and copy the passage exactly');
    const i = c.content.indexOf(find);
    const next = c.content.slice(0, i) + String(newText ?? '').replace(/\r\n?/g, '\n') + c.content.slice(i + find.length);
    this.save(c, next, next.trim() ? c.status : 'planned', `Passage changed: "${clampStr(find, 80).replace(/\s+/g, ' ')}"`);
  }

  /** Brings an earlier version of the text back. What it replaces is kept too, so this can be undone. Returns the chapter's id. */
  restore(id: unknown): number {
    const r = this.revision(id), c = this.chapter(r.chapter_id), own = new Set(this.pictures(c.id).map(p => p.id));
    // A picture deleted or moved to another chapter since then doesn't come back with the text.
    const content = r.content.replace(PICTURE_LINE, (line, _, n) => (own.has(Number(n)) ? line : '')).replace(/\n{3,}/g, '\n\n');
    this.save(c, content, c.status === 'planned' ? 'writing' : c.status, `Revision ${r.id} restored`);
    return c.id;
  }

  /** Puts a new picture after the paragraph that has the passage `after` in it (exactly once), or at the end of the chapter. */
  addPicture(id: unknown, o: { after?: unknown; caption?: unknown; shape?: unknown }): Picture {
    const c = this.chapter(id), after = String(o.after ?? '').replace(/\r\n?/g, '\n').trim(), shape = (o.shape ?? 'landscape') as Shape;
    if (!SHAPES.includes(shape)) throw new BadRequestException(`shape: ${SHAPES.join(', ')}`);
    if (!withoutPictures(c.content).trim()) throw new BadRequestException('This chapter has no text yet; write it first');
    const n = after ? c.content.split(after).length - 1 : 1;
    if (n !== 1) throw new BadRequestException(n ? `after appears ${n} times; include more of the text around it` : 'after is not in this chapter; read it with get_chapter and copy the passage exactly');
    const from = after ? c.content.indexOf(after) + after.length : c.content.length, gap = c.content.slice(from).search(/\n[ \t]*\n/), at = gap < 0 ? c.content.length : from + gap;
    const caption = clampStr(o.caption, 300).replace(/\s+/g, ' ').replace(/[[\]\\]/g, '\\$&');
    return this.dbs.tx(() => {
      const made = Number(this.dbs.run('INSERT INTO pictures (chapter_id, shape) VALUES (?, ?)', c.id, shape).lastInsertRowid);
      this.save(c, `${c.content.slice(0, at).trimEnd()}\n\n![${caption}](picture:${made})\n\n${c.content.slice(at).trimStart()}`.trimEnd(), c.status, 'Picture added');
      return this.picture(made);
    });
  }

  setPicture(id: number, patch: Partial<Cover>) {
    const p = { ...this.picture(id), ...patch };
    this.dbs.run('UPDATE pictures SET image = ?, state = ?, error = ?, prompt = ? WHERE id = ?', p.image, p.state, p.error, p.prompt, id);
    this.changed(p.chapter_id);
  }

  /** Takes a picture out of the text and forgets it. */
  removePicture(id: number) {
    const p = this.picture(id), c = this.chapter(p.chapter_id);
    const content = c.content.replace(PICTURE_LINE, (line, _, n) => (Number(n) === id ? '' : line)).replace(/\n{3,}/g, '\n\n').trimEnd();
    this.dbs.run('DELETE FROM pictures WHERE id = ?', id);
    this.save(c, content, c.status, 'Picture removed');
  }

  /** Returns the cover's file name, for the caller to delete. */
  remove(id: unknown): string {
    const c = this.chapter(id), image = this.cover(c.id).image;
    this.dbs.tx(() => {
      this.dbs.run('DELETE FROM chapters WHERE id = ?', c.id);
      this.dbs.run('DELETE FROM covers WHERE owner = ?', c.id);
      this.reorder(this.rows().map(r => r.id));
    });
    this.changed();
    return image;
  }

  /** Back to a new, empty book. People and settings stay. Chapter ids go on counting, so nothing old is ever taken for something new. */
  empty() {
    this.dbs.tx(() => {
      this.dbs.run('DELETE FROM chapters');
      this.dbs.run('DELETE FROM covers');
      this.dbs.run(`UPDATE book SET title = 'Untitled', subtitle = '', author = '', description = '', cover_style = '' WHERE id = 1`);
    });
    this.changed();
  }

  setCover(owner: number, patch: Partial<Cover>) {
    const c = { ...this.cover(owner), ...patch };
    this.dbs.run(`INSERT INTO covers (owner, image, state, error, prompt) VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(owner) DO UPDATE SET image = excluded.image, state = excluded.state, error = excluded.error, prompt = excluded.prompt`, owner, c.image, c.state, c.error, c.prompt);
    this.changed();
  }

  /* ---------- helpers ---------- */

  /** `change` says in words what happened, for the list of revisions. */
  private save(c: ChapterRow, content: string, status: Status, change: string) {
    if (content.length > MAX_CHAPTER) throw new BadRequestException(`A chapter can have up to ${MAX_CHAPTER.toLocaleString('en')} characters; split it`);
    // Adding to the end of an unfinished chapter loses nothing, so writing in parts doesn't fill the list.
    if (c.content.trim() && content !== c.content && (c.status === 'done' || !content.startsWith(c.content.trimEnd()))) {
      this.dbs.run('INSERT INTO revisions (chapter_id, content, change) VALUES (?, ?, ?)', c.id, c.content, change);
      this.dbs.run('DELETE FROM revisions WHERE chapter_id = ? AND id NOT IN (SELECT id FROM revisions WHERE chapter_id = ? ORDER BY id DESC LIMIT ?)', c.id, c.id, MAX_REVISIONS);
    }
    this.dbs.run('UPDATE chapters SET content = ?, status = ? WHERE id = ?', content, status, c.id);
    // A picture belongs to the chapter its line was last put in, so a passage can move to another chapter with its pictures.
    for (const p of pictureIds(content)) this.dbs.run('UPDATE pictures SET chapter_id = ? WHERE id = ?', c.id, p);
    this.changed(c.id);
    if (status === 'done' && c.status !== 'done') this.events.emit('done', c.id);
  }
  private text(v: unknown) {
    const s = String(v ?? '').replace(/\r\n?/g, '\n');
    if (s.length > MAX_CHAPTER) throw new BadRequestException(`A chapter can have up to ${MAX_CHAPTER.toLocaleString('en')} characters; split it`);
    return s;
  }
  private status(v: unknown, content: string): Status {
    if (!STATUSES.includes(v as Status)) throw new BadRequestException(`status: ${STATUSES.join(', ')}`);
    if (v === 'done' && !content.trim()) throw new BadRequestException("This chapter has no text yet, so it can't be done");
    return v as Status;
  }
  /** A 1-based place as an index, kept inside the list; the end when not given. */
  private place(at: unknown, length: number) { return at === undefined || at === null ? length - 1 : Math.min(length, Math.max(1, Math.round(Number(at)) || 1)) - 1; }
  private reorder(ids: number[]) { ids.forEach((id, i) => this.dbs.run('UPDATE chapters SET position = ? WHERE id = ?', i + 1, id)); }

  /** New revision for the book and for the chapters whose text or details changed; tells everyone who is reading. */
  private changed(...chapterIds: number[]) {
    const rev = this.dbs.get<{ rev: number }>('UPDATE book SET rev = rev + 1 WHERE id = 1 RETURNING rev')!.rev;
    for (const id of chapterIds) this.dbs.run('UPDATE chapters SET rev = ?, updated_at = ? WHERE id = ?', rev, now(), id);
    this.events.emit('change', rev);
  }
}
