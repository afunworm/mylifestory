import { DestroyRef, Injectable, inject, signal } from '@angular/core';
import { Api, Book } from './api';

/** The book as it is on the server right now. Provided by the reader page, so it only watches while that page is open. */
@Injectable()
export class BookStore {
  private api = inject(Api);
  readonly book = signal<Book | null>(null);
  /** Chapter text as HTML, by chapter id. */
  readonly texts = signal<ReadonlyMap<number, { rev: number; html: string }>>(new Map());
  readonly state = signal<'loading' | 'ready' | 'locked'>('loading');
  /** False while the connection for live updates is down. */
  readonly live = signal(false);

  private stop = new AbortController();
  private loading = false;
  private again = false;

  constructor() {
    inject(DestroyRef).onDestroy(() => this.stop.abort());
    void this.watch();
  }

  async unlock(password: string) { await this.api.unlock(password); this.state.set('loading'); void this.watch(); }

  /** Watches for changes and reconnects when the connection drops. Ends when the book is locked. */
  private async watch() {
    while (!this.stop.signal.aborted) {
      try { await this.api.watchBook(() => { this.live.set(true); void this.refresh(); }, this.stop.signal); }
      catch (e) { if ((e as { status?: number }).status === 401) { this.lock(); return; } }
      this.live.set(false);
      await new Promise(r => setTimeout(r, 3000));
    }
  }

  private lock() { this.live.set(false); this.book.set(null); this.texts.set(new Map()); this.state.set('locked'); }

  /** Gets the details, then only the chapters whose text changed. Changes that come in meanwhile cause one more round. */
  private async refresh() {
    if (this.loading) { this.again = true; return; }
    this.loading = true;
    try {
      do {
        this.again = false;
        const book = await this.api.book(), texts = new Map(this.texts());
        for (const id of texts.keys()) if (!book.chapters.some(c => c.id === id)) texts.delete(id);
        const stale = book.chapters.filter(c => c.words && texts.get(c.id)?.rev !== c.rev);
        while (stale.length) {
          // A chapter deleted since the details were read is simply left out; the next round drops it.
          const got = await Promise.all(stale.splice(0, 6).map(c => this.api.chapter(c.id).catch(e => { if (e.status === 404) return null; throw e; })));
          for (const t of got) if (t) texts.set(t.id, t);
        }
        this.texts.set(texts);
        this.book.set(book);
        this.state.set('ready');
      } while (this.again && !this.stop.signal.aborted);
    } catch (e) {
      if ((e as { status?: number }).status === 401) this.lock();
      // Anything else: try again soon, the page keeps showing what it has.
      else if (!this.stop.signal.aborted) setTimeout(() => void this.refresh(), 3000);
    } finally { this.loading = false; }
  }
}
