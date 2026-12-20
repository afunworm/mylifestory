/**
 * The geometry of a page being peeled. The page is a sheet from (0, 0) at the spine to (w, h); its loose corner starts at (w, cy), with
 * cy at the top or bottom. When that corner is held at `p`, the paper is creased along the line halfway between the two, and what lies
 * beyond the crease is turned over onto the rest. At (-w, cy) the whole sheet lies on the other side of the spine.
 */
export interface Point { x: number; y: number }
export interface Fold {
  /** clip-path of the part that still lies flat */
  stay: string;
  /** clip-path of the part that was lifted: there the next page shows */
  gone: string;
  /** clip-path of the turned-over part, where it is now */
  over: string;
  /** where the back of the page goes: its transform, and its clip-path before that transform */
  back: string;
  backClip: string;
  /** puts a strip on the crease, reaching away from it over the next page (cast), or over the turned part (curl) */
  cast: string;
  curl: string;
  /** how far the corner has come, in pixels */
  lift: number;
}

const css = (ps: Point[]) => (ps.length ? `polygon(${ps.map(p => `${p.x.toFixed(1)}px ${p.y.toFixed(1)}px`).join(', ')})` : 'polygon(0 0)');

/** The part of a shape where `side` is positive. */
function cut(shape: Point[], side: (p: Point) => number): Point[] {
  const out: Point[] = [];
  shape.forEach((a, i) => {
    const b = shape[(i + 1) % shape.length], sa = side(a), sb = side(b);
    if (sa >= 0) out.push(a);
    if ((sa > 0 && sb < 0) || (sa < 0 && sb > 0)) { const t = sa / (sa - sb); out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }); }
  });
  return out;
}

/** Paper doesn't stretch: the corner can't get further from either end of the spine than it is when the page lies flat. */
export function tether(p: Point, w: number, h: number, cy: number): Point {
  for (const [y, max] of [[h - cy, Math.hypot(w, h)], [cy, w]]) {
    const d = Math.hypot(p.x, p.y - y);
    if (d > max) p = { x: (p.x * max) / d, y: y + ((p.y - y) * max) / d };
  }
  return p;
}

export function fold(p: Point, w: number, h: number, cy: number): Fold | null {
  const lift = Math.hypot(w - p.x, cy - p.y);
  if (lift < 1) return null;
  const nx = (w - p.x) / lift, ny = (cy - p.y) / lift, mx = (w + p.x) / 2, my = (cy + p.y) / 2;
  const side = (q: Point) => (q.x - mx) * nx + (q.y - my) * ny;
  const sheet = [{ x: 0, y: 0 }, { x: w, y: 0 }, { x: w, y: h }, { x: 0, y: h }];
  const gone = cut(sheet, side);
  // Turning over = mirroring in the crease: x' = R x + t, with R = I - 2 n nᵀ. The back of the page is itself mirrored (its left edge is
  // behind the right edge), and two mirrorings make a rotation, so its text reads the right way round.
  const r11 = 1 - 2 * nx * nx, r12 = -2 * nx * ny, r22 = 1 - 2 * ny * ny, k = 2 * (mx * nx + my * ny);
  const angle = (Math.atan2(ny, nx) * 180) / Math.PI;
  const strip = (deg: number) => `translate(${mx.toFixed(1)}px, ${my.toFixed(1)}px) rotate(${deg.toFixed(2)}deg)`;
  return {
    lift, stay: css(cut(sheet, q => -side(q))), gone: css(gone),
    over: css(gone.map(q => ({ x: q.x - 2 * side(q) * nx, y: q.y - 2 * side(q) * ny }))),
    back: `matrix(${[-r11, -r12, r12, r22, r11 * w + k * nx, r12 * w + k * ny].map(v => v.toFixed(5)).join(', ')})`,
    backClip: css(gone.map(q => ({ x: w - q.x, y: q.y }))),
    cast: strip(angle), curl: strip(angle + 180),
  };
}
