import { computed, signal } from '@angular/core';
import { Point, fold, tether } from './fold';
import type { Layout } from './pages';

/** One leaf in the air, between the views `a` and `b` (a < b). Covers are boards: they swing, paper peels. */
interface Turn { a: number; b: number; board: boolean; /** held by its top corner */ top: boolean }

const MS = 900;
/** How far a corner lifts when the mouse is near it. */
const PEEK = 46;
const ease = (t: number) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);

/**
 * Moves the loose corner of the leaf: by itself (turning), after the pointer (dragging), or a little (peeking). Everything that shows
 * follows from where that corner (`tip`) is: x runs from w (not turned) to -w (turned).
 */
export class Turning {
  readonly now = signal<Turn | null>(null);
  readonly tip = signal<Point>({ x: 0, y: 0 });
  /** 0 = not turned, 1 = turned. */
  readonly part = computed(() => { const w = this.l().w || 1; return Math.max(0, Math.min(1, (w - this.tip().x) / (2 * w))); });
  readonly fold = computed(() => { const t = this.now(), l = this.l(); return t && !t.board ? fold(tether(this.tip(), l.w, l.h, this.cy(t)), l.w, l.h, this.cy(t)) : null; });
  /** The angle of a cover, in degrees. */
  readonly angle = computed(() => (-Math.acos(1 - 2 * this.part()) * 180) / Math.PI);
  /** Shadows grow as the page leaves the book, and fade as it lands. */
  readonly shade = computed(() => Math.min(1, (this.fold()?.lift ?? 0) / 120, ((1 - this.part()) * 2 * this.l().w) / 160));
  /** The width of the bend at the crease. */
  readonly bend = computed(() => Math.min(this.l().w * 0.34, (this.fold()?.lift ?? 0) * 0.5));

  private frame = 0;
  private held: { target: Point } | null = null;

  constructor(private readonly l: () => Layout) {}

  /** Nothing in the air any more. */
  stop() { cancelAnimationFrame(this.frame); this.held = null; this.now.set(null); }

  /** Turns from one view to another; carries on when that very leaf is already lifted. */
  run(from: number, to: number, last: number, top: boolean) {
    this.lift(from, to, last, top);
    this.fly(to > from ? -1 : 1);
  }

  /** Holds the leaf towards another view, its corner moved by (dx, dy) from where it lies. */
  hold(from: number, to: number, last: number, top: boolean, dx: number, dy: number) {
    this.lift(from, to, last, top);
    const home = this.home(to > from ? 1 : -1), w = this.l().w, target = { x: Math.max(-w, Math.min(w, home.x + dx)), y: home.y + dy };
    if (this.held) { this.held.target = target; return; }
    cancelAnimationFrame(this.frame);
    this.held = { target };
    // A little behind the pointer: paper has some weight.
    const step = () => {
      if (!this.held) return;
      const p = this.tip(), t = this.held.target;
      this.tip.set({ x: p.x + (t.x - p.x) * 0.24, y: p.y + (t.y - p.y) * 0.24 });
      this.frame = requestAnimationFrame(step);
    };
    step();
  }
  peek(from: number, to: number, last: number, top: boolean) {
    const board = this.isBoard(from, to, last), out = to > from ? -1 : 1;
    this.hold(from, to, last, top, out * (board ? 14 : PEEK), board ? 0 : (top ? 1 : -1) * PEEK * 0.7);
  }

  /** Lets the leaf fall: on to the other side, or back where it came from. */
  drop(side: 1 | -1) { if (this.now()) this.fly(side); }

  private isBoard(from: number, to: number, last: number) { return Math.min(from, to) === 0 || Math.max(from, to) === last; }
  private cy(t: Turn) { return t.top ? 0 : this.l().h; }
  private home(side: 1 | -1): Point { return { x: side * this.l().w, y: this.cy(this.now()!) }; }

  private lift(from: number, to: number, last: number, top: boolean) {
    const a = Math.min(from, to), b = Math.max(from, to), t = this.now();
    if (t && t.a === a && t.b === b) return;
    this.stop();
    this.now.set({ a, b, board: this.isBoard(from, to, last), top });
    this.tip.set(this.home(to > from ? 1 : -1));
  }

  private fly(side: 1 | -1) {
    cancelAnimationFrame(this.frame);
    this.held = null;
    const start = this.tip(), end = this.home(side), l = this.l(), way = Math.abs(end.x - start.x) / (2 * l.w);
    // The corner goes over in an arc, so the crease runs slanted across the page.
    const arc = (this.now()!.top ? 1 : -1) * l.h * 0.2 * way, ms = Math.max(180, MS * Math.sqrt(way));
    let t0 = 0;
    const step = (t: number) => {
      t0 ||= t;
      const k = Math.min(1, (t - t0) / ms), e = ease(k);
      this.tip.set({ x: start.x + (end.x - start.x) * e, y: start.y + (end.y - start.y) * e + arc * Math.sin(Math.PI * e) });
      if (k < 1) this.frame = requestAnimationFrame(step); else this.now.set(null);
    };
    this.frame = requestAnimationFrame(step);
  }
}
