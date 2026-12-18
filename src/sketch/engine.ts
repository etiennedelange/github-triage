/* The general part of the portfolio's sketch engine (etiennedelange/portfolio, src/sketch/engine.ts):
   every drawing is a list of pencil strokes, redrawn with a little seeded wobble on each "boil" frame.
   Copied, not shared, until it moves into its own package (docs/plans/2026-12-18-triage-garden.md,
   phase 1). Keep changes here small and send them back to the portfolio. The portfolio's scene
   drawings (lamp, desk, hill) stay there; the garden's plants are in ./plants.ts. */

/** The SVG path layers a stroke can land on (each is styled separately). */
export type Layer = "fill2" | "fill" | "bg" | "hat" | "ink" | "col" | "c2" | "c3" | "c4";

/** A point in sketch units. */
export type Pt = [number, number];

/** One pencil stroke: its points, its layer, and `f: 1` when it is a filled shape. */
export interface Stroke {
  p: Pt[];
  k: Layer;
  f?: 1;
}

/** One SVG path string per layer. */
export type Layers = Record<Layer, string>;

/** Anything the engine only tests for truthiness (the sources pass booleans and 0/1). */
export type Flag = boolean | number | null | undefined;

/** Strokes, possibly nested in arrays; falsy entries are skipped when flattened. */
export type StrokeInput = Stroke | StrokeInput[] | null | undefined | false;

// Seeded random number generator (mulberry32 over a hashed seed).
export function RNG(seed: number): () => number {
  let a = (seed * 2654435761) >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const PI = Math.PI;

// Straight line, sampled roughly every 10 units.
export function ln(x1: number, y1: number, x2: number, y2: number, k?: Layer): Stroke {
  const n = Math.max(2, Math.ceil(Math.hypot(x2 - x1, y2 - y1) / 10));
  const p: Pt[] = [];
  for (let i = 0; i <= n; i++) {
    p.push([x1 + ((x2 - x1) * i) / n, y1 + ((y2 - y1) * i) / n]);
  }
  return { p, k: k || "ink" };
}

// Polyline as separate lines that slightly overshoot their corners; optionally closed.
export function pl(pts: Pt[], k?: Layer, close?: Flag): Stroke[] {
  const q = close ? pts.concat([pts[0]]) : pts;
  const o: Stroke[] = [];
  for (let i = 0; i < q.length - 1; i++) {
    const a = q[i];
    const b = q[i + 1];
    const d = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const e = Math.min(1.6, d * 0.08);
    const ux = ((b[0] - a[0]) / d) * e;
    const uy = ((b[1] - a[1]) / d) * e;
    o.push(ln(a[0] - ux, a[1] - uy, b[0] + ux, b[1] + uy, k));
  }
  return o;
}

// Elliptical arc from angle a0 to a1, optionally rotated about its centre.
export function arc(cx: number, cy: number, rx: number, ry: number, a0: number, a1: number, k?: Layer, rot?: number): Stroke {
  const n = Math.max(4, Math.ceil((Math.abs(a1 - a0) * Math.max(rx, ry)) / 6));
  const p: Pt[] = [];
  const c = Math.cos(rot || 0);
  const s = Math.sin(rot || 0);
  for (let i = 0; i <= n; i++) {
    const a = a0 + ((a1 - a0) * i) / n;
    const x = Math.cos(a) * rx;
    const y = Math.sin(a) * ry;
    p.push([cx + x * c - y * s, cy + x * s + y * c]);
  }
  return { p, k: k || "ink" };
}

// Free curve through the given points.
export function cv(pts: Pt[], k?: Layer): Stroke {
  return { p: pts, k: k || "ink" };
}

// Filled polygon (drawn closed, appears all at once).
export function fil(pts: Pt[], k?: Layer): Stroke {
  return { p: pts, k: k || "fill", f: 1 };
}

// Hatching: parallel lines at angle `ang`, `gap` apart, clipped to a polygon.
export function hatch(poly: Pt[], ang: number, gap: number, k?: Layer): Stroke[] {
  const c = Math.cos(-ang);
  const s = Math.sin(-ang);
  const q = poly.map((p): Pt => [p[0] * c - p[1] * s, p[0] * s + p[1] * c]);
  let lo = 1e9;
  let hi = -1e9;
  const o: Stroke[] = [];
  q.forEach((p) => {
    lo = Math.min(lo, p[1]);
    hi = Math.max(hi, p[1]);
  });
  for (let y = lo + gap * 0.6; y < hi; y += gap) {
    const xs: number[] = [];
    for (let i = 0; i < q.length; i++) {
      const a = q[i];
      const b = q[(i + 1) % q.length];
      if ((a[1] <= y && b[1] > y) || (b[1] <= y && a[1] > y)) {
        xs.push(a[0] + ((y - a[1]) / (b[1] - a[1])) * (b[0] - a[0]));
      }
    }
    xs.sort((a, b) => a - b);
    for (let j = 0; j + 1 < xs.length; j += 2) {
      const x1 = xs[j] + 1;
      const x2 = xs[j + 1] - 1;
      if (x2 - x1 < 2) continue;
      const m = (x1 + x2) / 2;
      const row: Pt[] = [
        [x1, y],
        [m, y],
        [x2, y],
      ];
      o.push({
        k: k || "hat",
        p: row.map((p): Pt => [p[0] * c + p[1] * s, -p[0] * s + p[1] * c]),
      });
    }
  }
  return o;
}

// Points of an almost-closed ellipse outline (n segments, default 18).
export function ell(cx: number, cy: number, rx: number, ry: number, rot?: number, n?: number): Pt[] {
  return arc(cx, cy, rx, ry, 0, 2 * PI * (1 - 1 / (n || 18)), undefined, rot).p;
}

// Rounds to one decimal place.
export function fx(n: number): number {
  return Math.round(n * 10) / 10;
}

// Turns points into a smooth SVG path string (quadratic curves through midpoints).
export function smooth(p: Pt[]): string {
  const n = p.length;
  if (n < 2) return "";
  let d = "M" + fx(p[0][0]) + " " + fx(p[0][1]);
  if (n == 2) return d + "L" + fx(p[1][0]) + " " + fx(p[1][1]);
  for (let i = 1; i < n - 1; i++) {
    const mx = (p[i][0] + p[i + 1][0]) / 2;
    const my = (p[i][1] + p[i + 1][1]) / 2;
    d += "Q" + fx(p[i][0]) + " " + fx(p[i][1]) + " " + fx(mx) + " " + fx(my);
  }
  return d + "L" + fx(p[n - 1][0]) + " " + fx(p[n - 1][1]);
}

// An empty set of layer paths.
export function blank(): Layers {
  return { fill2: "", fill: "", bg: "", hat: "", ink: "", col: "", c2: "", c3: "", c4: "" };
}

/* draw strokes → path strings. prog 0..1 reveals strokes in drawing order (erasing = going back). */
let WOB = 1;

// Sets the global wobble multiplier applied to every draw() jitter amount.
export function setWobble(n: number): void {
  WOB = n;
}

// Renders strokes into per-layer path strings with seeded jitter, revealing the first `prog` of them.
export function draw(strokes: StrokeInput[], seed: number, amt: number, prog: number, out?: Layers, dx?: number, dy?: number): Layers {
  const list = flat(strokes);
  amt *= WOB;
  const res = out || blank();
  dx = dx || 0;
  dy = dy || 0;
  const r = RNG(seed);
  let total = 0;
  for (let i = 0; i < list.length; i++) {
    total += list[i].f ? 4 : list[i].p.length;
  }
  let left = prog >= 1 ? 1e9 : Math.round(total * prog);
  for (let i = 0; i < list.length; i++) {
    const s = list[i];
    const len = s.f ? 4 : s.p.length;
    if (left < 2) break;
    const n = Math.min(len, left);
    left -= len;
    const ox = (r() - 0.5) * amt * 1.3 + dx;
    const oy = (r() - 0.5) * amt * 1.3 + dy;
    const pts: Pt[] = [];
    if (s.f) {
      if (n < len) continue;
      let d = "";
      for (let j = 0; j < s.p.length; j++) {
        d += (j ? "L" : "M") + fx(s.p[j][0] + ox + (r() - 0.5) * amt) + " " + fx(s.p[j][1] + oy + (r() - 0.5) * amt);
      }
      res[s.k] += d + "Z";
      continue;
    }
    for (let j2 = 0; j2 < n; j2++) {
      pts.push([s.p[j2][0] + ox + (r() - 0.5) * amt, s.p[j2][1] + oy + (r() - 0.5) * amt]);
    }
    res[s.k] += smooth(pts);
  }
  return res;
}

// Flattens nested stroke arrays into one list, dropping falsy entries.
export function flat(a: StrokeInput[]): Stroke[] {
  const o: Stroke[] = [];
  const f = (x: StrokeInput[]): void => {
    for (let i = 0; i < x.length; i++) {
      const e = x[i];
      if (Array.isArray(e)) f(e);
      else if (e) o.push(e);
    }
  };
  f(a);
  return o;
}

// Rotates strokes by angle a, scales by sc (default 1) and moves them to (x, y).
export function rot(strokes: StrokeInput[], a: number, x: number, y: number, sc?: number): Stroke[] {
  const list = flat(strokes);
  const c = Math.cos(a) * (sc || 1);
  const s = Math.sin(a) * (sc || 1);
  return list.map((st): Stroke => ({
    k: st.k,
    f: st.f,
    p: st.p.map((p): Pt => [x + p[0] * c - p[1] * s, y + p[0] * s + p[1] * c]),
  }));
}

/* ---------- the desk ---------- */

/* ---- the morph: one drawing turning into another as the visitor scrolls ---- */

// Resamples a polyline to n points evenly spaced along its length.
function resamp(p: Pt[], n: number): Pt[] {
  if (p.length === n) return p;
  if (p.length < 2) return Array.from({ length: n }, () => p[0]!);
  const L = [0];
  for (let i = 1; i < p.length; i++) L.push(L[i - 1]! + Math.hypot(p[i]![0] - p[i - 1]![0], p[i]![1] - p[i - 1]![1]));
  const T = L[L.length - 1] || 1;
  const o: Pt[] = [];
  let j = 1;
  for (let i = 0; i < n; i++) {
    const d = (T * i) / (n - 1);
    while (j < p.length - 1 && L[j]! < d) j++;
    const a = p[j - 1]!;
    const b = p[j]!;
    const f = (d - L[j - 1]!) / (L[j]! - L[j - 1]! || 1);
    o.push([a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]);
  }
  return o;
}

function cen(p: Pt[]): Pt {
  let x = 0;
  let y = 0;
  for (const q of p) {
    x += q[0];
    y += q[1];
  }
  return [x / p.length, y / p.length];
}

export function ease(x: number): number {
  return x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x);
}

const COLOURED = /^(col|c2|c3|c4)$/;

/** morph()'s pairings so far: [A index, B index] pairs, and which strokes of each drawing are taken */
const PAIRINGS = new Map<string, { idx: [number, number][]; ua: boolean[]; ub: boolean[] }>();

/** Turns drawing A into drawing B at t (0–1). Strokes are paired nearest-first (`map` pins chosen
 * pairs, as [A index, B index]); the ones left over shrink into, or grow out of, the other drawing. */
export function morph(A0: StrokeInput[], B0: StrokeInput[], t: number, map?: [number, number][]): Stroke[] {
  const A = flat(A0);
  const B = flat(B0);
  if (t <= 0) return A;
  if (t >= 1) return B;
  const out: Stroke[] = [];
  for (const isF of [true, false]) {
    const a = A.filter((s) => !!s.f === isF);
    const b = B.filter((s) => !!s.f === isF);
    if (!a.length && !b.length) continue;
    // flat fills don't morph: they swap over in the middle
    if (isF) {
      if (t < 0.35) out.push(...a);
      else if (t > 0.7) out.push(...b);
      continue;
    }
    // each drawing's centres normalised to its own box, so "top of the house" pairs with "top of the lamp"
    const box = (c: Pt[]): Pt[] => {
      let x0 = 1e9;
      let x1 = -1e9;
      let y0 = 1e9;
      let y1 = -1e9;
      for (const q of c) {
        x0 = Math.min(x0, q[0]);
        x1 = Math.max(x1, q[0]);
        y0 = Math.min(y0, q[1]);
        y1 = Math.max(y1, q[1]);
      }
      return c.map((q): Pt => [(q[0] - x0) / (x1 - x0 || 1), (q[1] - y0) / (y1 - y0 || 1)]);
    };
    const na = box(a.map((s) => cen(s.p)));
    const nb = box(b.map((s) => cen(s.p)));
    // Who pairs with whom is worked out once per pair of drawings (same pencils, same pins), not on
    // every frame of the scroll: the drawings only sway a little between frames.
    // Keyed on the layers and where each stroke sits, so two different drawings with the same
    // pencils don't share a pairing (the garden morphs many). Rounded: a little sway still hits.
    const where = (n: Pt[]) => n.map((q) => `${Math.round(q[0] * 8)},${Math.round(q[1] * 8)}`).join(";");
    const key = a.map((s) => s.k).join() + "|" + b.map((s) => s.k).join() + "|" + where(na) + "|" + where(nb) + "|" + (map ?? []).join();
    let pairing = PAIRINGS.get(key);
    if (!pairing) {
      const ua: boolean[] = [];
      const ub: boolean[] = [];
      const idx: [number, number][] = [];
      // the chosen pairs go first; a B stroke may take several A strokes (they converge on it)
      for (const [qa, qb] of map ?? []) {
        const ia = a.indexOf(A[qa]!);
        const ib = b.indexOf(B[qb]!);
        if (ia < 0 || ib < 0) continue;
        if (!ua[ia]) idx.push([ia, ib]);
        ua[ia] = ub[ib] = true;
      }
      const m = idx.length + Math.min(a.filter((_, i) => !ua[i]).length, b.filter((_, i) => !ub[i]).length);
      const all: [number, number, number][] = [];
      for (let i = 0; i < a.length; i++)
        for (let j = 0; j < b.length; j++) {
          const same = a[i]!.k === b[j]!.k;
          // a coloured stroke would rather pair with its own colour
          const cost = same ? 0 : COLOURED.test(a[i]!.k) || COLOURED.test(b[j]!.k) ? 1.5 : 0.35;
          all.push([Math.hypot(na[i]![0] - nb[j]![0], na[i]![1] - nb[j]![1]) + cost, i, j]);
        }
      all.sort((x, y) => x[0] - y[0]);
      for (let i = 0; i < all.length && idx.length < m; i++) {
        const [, ia, ib] = all[i]!;
        if (ua[ia] || ub[ib]) continue;
        ua[ia] = ub[ib] = true;
        idx.push([ia, ib]);
      }
      if (PAIRINGS.size > 500) PAIRINGS.delete(PAIRINGS.keys().next().value!);
      PAIRINGS.set(key, (pairing = { idx, ua, ub }));
    }
    const { ua, ub } = pairing;
    // [from, to, delay]: higher and further-right strokes of B land a little later
    const pairs = pairing.idx.map(([ia, ib]): [Stroke, Stroke, number] => [a[ia]!, b[ib]!, (1 - nb[ib]![1]) * 0.32 + nb[ib]![0] * 0.06]);
    const near = (c: Pt, list: Stroke[], cl: Pt[]) => {
      let bi = 0;
      let bd = 1e9;
      cl.forEach((q, z) => {
        const d = Math.hypot(c[0] - q[0], c[1] - q[1]);
        if (d < bd) {
          bd = d;
          bi = z;
        }
      });
      return list[bi]!;
    };
    for (const [sa, sb, dl] of pairs) {
      const n = Math.max(sa.p.length, sb.p.length, 2);
      const pa = resamp(sa.p, n);
      const pb = resamp(sb.p, n);
      // a stroke that starts late still lands on time: it moves over the rest of the range
      const e = ease((t - dl) / (1 - dl));
      const ca = cen(pa);
      const cb = cen(pb);
      // it hops a little on the way, more the further it goes
      const lift = Math.sin(PI * e) * Math.min(26, Math.hypot(cb[0] - ca[0], cb[1] - ca[1]) * 0.22);
      out.push({
        k: e < 0.5 ? sa.k : sb.k,
        p: pa.map((q, z): Pt => [q[0] + (pb[z]![0] - q[0]) * e, q[1] + (pb[z]![1] - q[1]) * e - lift]),
      });
    }
    // leftovers: out of A they shrink to a point on the nearest B stroke and are gone by 60%;
    // out of B they grow from the nearest A stroke after 40%
    if (b.length && t <= 0.6)
      a.forEach((s, i) => {
        if (ua[i]) return;
        const tb = near(na[i]!, b, nb);
        const pt = tb.p[Math.floor(tb.p.length / 2)]!;
        const u = ease(t / 0.6);
        out.push({
          k: s.k,
          p: s.p.map((q): Pt => [q[0] + (pt[0] - q[0]) * u, q[1] + (pt[1] - q[1]) * u]),
        });
      });
    if (a.length && t >= 0.4)
      b.forEach((s, j) => {
        if (ub[j]) return;
        const ta = near(nb[j]!, a, na);
        const pf = ta.p[Math.floor(ta.p.length / 2)]!;
        const w = ease((t - 0.4) / 0.6);
        out.push({
          k: s.k,
          p: s.p.map((q): Pt => [pf[0] + (q[0] - pf[0]) * w, pf[1] + (q[1] - pf[1]) * w]),
        });
      });
    if (!a.length && t > 0.4) out.push(...b);
    if (!b.length && t < 0.6) out.push(...a);
  }
  return out;
}
