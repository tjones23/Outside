import { bracketHour, PTYPE, ecmwfGrid, type EcmwfGrid, type EcmwfStep } from "./ecmwf";
import { latToPixel, lonToPixel, pixelToLat, pixelToLon, TILE_SIZE, type LatLonGrid } from "./mrms";
import { PRECIP_SCALES } from "./precip-type";
import type { RadarFrame } from "./types";

/**
 * ECMWF precipitation as map tiles, in two views:
 *
 * - **total** — everything forecast to fall from now until 9 a.m. each
 *   morning, one frame a day: the loop grows into the ten-day total. Its
 *   colors are liquid amounts.
 * - **rate** — the average rate over the period ending at each step (3 or 6
 *   hours), like a radar loop of the forecast.
 *
 * Both are colored by kind as the rain/snow radar is — rain, snow or mix —
 * with the radar's own scales, so the two read alike. The kind comes from
 * the snowfall share of what fell (ECMWF's `sf` against `tp`); the rate view
 * adds ice (freezing rain, freezing drizzle and sleet) from the type at the
 * period's end, which the totals can't have: ECMWF accumulates only snow.
 *
 * A tile blends the four grid points around each pixel, amounts bilinearly
 * and kinds by weight, as the radar does, so the 0.25° grid draws as smooth
 * contours instead of 25 km squares. Everything here is pure.
 */

export type EcmwfView = "total" | "rate";
export const ECMWF_VIEWS: readonly EcmwfView[] = ["total", "rate"];

/** How tiles are drawn. Bump it whenever that changes: the version in each tile URL keeps browsers from showing old ones. */
export const ECMWF_RENDER_VERSION = 1;
/**
 * Tiles are drawn to zoom 7, where a pixel is ~1 km and the 0.25° grid is
 * long smoothed out; past it they are stretched.
 */
export const ECMWF_MAX_NATIVE_ZOOM = 7;

export type EcmwfKind = "rain" | "snow" | "mix" | "ice";
/** In palette order. Index 0 in a frame's kinds is "nothing"; kind k is `ECMWF_KINDS[k - 1]`. */
export const ECMWF_KINDS: readonly EcmwfKind[] = ["rain", "snow", "mix", "ice"];
const RAIN = 1, SNOW = 2, MIX = 3, ICE = 4;

/** Snow share of what fell at or above which it counts as snow, and at or below which as rain; mix between. */
export const SNOW_SHARE = 0.7;
export const RAIN_SHARE = 0.3;
/** ECMWF's types that are ice: freezing rain, freezing drizzle and ice pellets (sleet). */
const ICE_PTYPES = new Set<number>([PTYPE.freezingRain, PTYPE.freezingDrizzle, PTYPE.icePellets]);

const MM_PER_INCH = 25.4;

/**
 * The lower edge of each color step, in inches of water (totals) or inches
 * of water an hour (rate): 14 steps, as in the radar's scales.
 */
export const ECMWF_STEPS_IN: Record<EcmwfView, readonly number[]> = {
  total: [0.01, 0.05, 0.1, 0.25, 0.5, 0.75, 1, 1.5, 2, 3, 4, 6, 8, 10],
  rate: [0.005, 0.01, 0.02, 0.03, 0.05, 0.075, 0.1, 0.15, 0.2, 0.3, 0.4, 0.5, 0.75, 1],
};
const LEVELS = 14;

/**
 * Ice has no scale on the radar, which has no ice class: orange to dark red,
 * apart from rain's greens, snow's blues and mix's pinks.
 */
export const ICE_SCALE: readonly string[] = [
  "#FFE0C2", "#FFCB9A", "#FFB570", "#FF9F4A", "#FA8630", "#EE6E1E", "#DD5714",
  "#C9420F", "#B3300D", "#9C220C", "#86170B", "#710F0A", "#5D0909", "#4A0606",
];

/** Each kind's 14 colors, in `ECMWF_KINDS` order. */
export const ECMWF_SCALES: Record<EcmwfKind, readonly string[]> = {
  rain: PRECIP_SCALES.rain.map(([, c]) => c),
  snow: PRECIP_SCALES.snow.map(([, c]) => c),
  mix: PRECIP_SCALES.mix.map(([, c]) => c),
  ice: ICE_SCALE,
};

/** The tile palette after index 0 (clear): 14 colors per kind in `ECMWF_KINDS` order. */
export const ECMWF_PALETTE: readonly string[] = ECMWF_KINDS.flatMap((kind) => ECMWF_SCALES[kind]);

// --- Frames -----------------------------------------------------------------------

/** One frame on the stored grid: an amount (mm, or mm an hour for rate) and a kind per point. */
export interface EcmwfFrame {
  grid: EcmwfGrid;
  amount: Float32Array;
  /** 0 where nothing fell; else 1 rain, 2 snow, 3 mix, 4 ice. */
  kind: Uint8Array;
}

/**
 * The frame for what falls between two steps of a run, `from` and `to`
 * hours: their difference, since both are totals from the run's start. Rate
 * divides by the hours between them and takes ice from the type at `to`.
 */
export function buildFrame(view: EcmwfView, from: EcmwfStep, to: EcmwfStep, hours: number, grid: EcmwfGrid = ecmwfGrid()): EcmwfFrame {
  const n = grid.width * grid.height;
  if (to.tp.length !== n || from.tp.length !== n) throw new Error("ECMWF steps don't match the grid");
  if (!(hours > 0)) throw new Error("ECMWF frame needs a later step");
  const amount = new Float32Array(n);
  const kind = new Uint8Array(n);
  for (let k = 0; k < n; k++) {
    // Totals never shrink; packing can make them wobble by a hair.
    const fell = Math.max(0, to.tp[k] - from.tp[k]);
    if (fell <= 0) continue;
    amount[k] = view === "rate" ? fell / hours : fell;
    if (view === "rate" && ICE_PTYPES.has(to.ptype[k])) {
      kind[k] = ICE;
      continue;
    }
    const share = Math.max(0, to.sf[k] - from.sf[k]) / fell;
    kind[k] = share >= SNOW_SHARE ? SNOW : share <= RAIN_SHARE ? RAIN : MIX;
  }
  return { grid, amount, kind };
}

/** Stored amounts are float32, so a whole inch can come back a hair under its step. */
const EDGE = 1 + 1e-6;

/** The palette index for an amount (mm, or mm an hour) and kind (1–4); 0 below the first step. */
export function ecmwfPaletteIndex(view: EcmwfView, amountMm: number, kind: number): number {
  const steps = ECMWF_STEPS_IN[view];
  const inches = (amountMm / MM_PER_INCH) * EDGE;
  if (kind < 1 || !(inches >= steps[0])) return 0;
  let level = 0;
  while (level + 1 < LEVELS && inches >= steps[level + 1]) level++;
  return (kind - 1) * LEVELS + level + 1;
}

/**
 * The frames to show from a run's steps on hand at `nowMs`, and their tile
 * URLs: for rates, every step (thinned as `framesToShow` says); for totals,
 * one a day at `DAILY_TOTAL_HOUR` in `timeZone`, all measured from the same
 * base.
 */
export function ecmwfFrames(view: EcmwfView, run: number, steps: readonly number[], nowMs: number, timeZone = "UTC"): RadarFrame[] {
  if (view === "total") {
    const { base, hours } = dailyTotals(run, steps, nowMs, timeZone);
    return hours.map((to) => ({ time: run + to * 3600, url: ecmwfTileUrl(view, run, base, to) }));
  }
  return framesToShow(run, steps, nowMs).map(({ from, to }) => ({ time: run + to * 3600, url: ecmwfTileUrl(view, run, from, to) }));
}

/** The local hour each daily total runs to: what's fallen by 9 a.m. */
export const DAILY_TOTAL_HOUR = 9;

/** `timeZone` if this runtime knows it, else null. */
export function knownTimeZone(timeZone: string | null | undefined): string | null {
  if (!timeZone || timeZone.length > 64) return null;
  try {
    return new Intl.DateTimeFormat("en-US", { timeZone }).resolvedOptions().timeZone;
  } catch {
    return null;
  }
}

/**
 * The daily totals' frames: the base (the last step at or before now, else
 * the first), and the hours after the run at which it's `DAILY_TOTAL_HOUR`
 * in `timeZone`, from after now to the last step on hand. Each needs the
 * steps around it on hand, since it's interpolated between them.
 */
export function dailyTotals(run: number, steps: readonly number[], nowMs: number, timeZone: string): { base: number; hours: number[] } {
  const sorted = [...steps].sort((a, b) => a - b);
  if (sorted.length < 2) return { base: sorted[0] ?? 0, hours: [] };
  const now = nowMs / 1000;
  const base = sorted.filter((s) => run + s * 3600 <= now).at(-1) ?? sorted[0];
  const have = new Set(sorted);
  const hourOf = new Intl.DateTimeFormat("en-US", { timeZone, hour: "numeric", hourCycle: "h23" });
  const hours: number[] = [];
  for (let h = base + 1; h <= sorted[sorted.length - 1]; h++) {
    if (run + h * 3600 <= now) continue;
    if (Number(hourOf.format(new Date((run + h * 3600) * 1000))) !== DAILY_TOTAL_HOUR) continue;
    const around = bracketHour(h);
    if (around && have.has(around.a) && have.has(around.b)) hours.push(h);
    // The next 9 a.m. is at least 23 hours on, even across a clock change.
    h += 22;
  }
  return { base, hours };
}

/** Frames at most this many hours apart for the first three days, and every step after. */
const EARLY_GAP_HOURS = 3;
const LATE_GAP_HOURS = 6;
const EARLY_HOURS = 72;

/**
 * The rate frames, from the steps on hand: after the base (the last at or
 * before now, else the first), each later step that keeps frames 3 hours
 * apart for three days and 6 after. Each comes with the step before it.
 */
export function framesToShow(run: number, steps: readonly number[], nowMs: number): { from: number; to: number }[] & { base: number } {
  const sorted = [...steps].sort((a, b) => a - b);
  const now = nowMs / 1000;
  let baseIndex = 0;
  sorted.forEach((s, i) => {
    if (run + s * 3600 <= now) baseIndex = i;
  });
  const base = sorted[baseIndex];
  const out: { from: number; to: number }[] = [];
  let last = base;
  for (let i = baseIndex + 1; i < sorted.length; i++) {
    const to = sorted[i];
    const gap = to - base < EARLY_HOURS ? EARLY_GAP_HOURS : LATE_GAP_HOURS;
    if (to - last < gap) continue;
    out.push({ from: sorted[i - 1], to });
    last = to;
  }
  return Object.assign(out, { base: base ?? 0 });
}

/** `/api/ecmwf/total/1796947200/18-240/{z}/{x}/{y}.png?v=1`. */
export function ecmwfTileUrl(view: EcmwfView, run: number, from: number, to: number): string {
  return `/api/ecmwf/${view}/${run}/${from}-${to}/{z}/{x}/{y}.png?v=${ECMWF_RENDER_VERSION}`;
}

/** A tile URL's `18-240`, or null if it isn't one. */
export function parseSpan(span: string): { from: number; to: number } | null {
  const m = /^(\d{1,3})-(\d{1,3})$/.exec(span);
  if (!m) return null;
  const from = Number(m[1]), to = Number(m[2]);
  return to > from ? { from, to } : null;
}

// --- Tiles ------------------------------------------------------------------------

const latLon = (g: EcmwfGrid): LatLonGrid => ({ ni: g.width, nj: g.height, la1: g.north, lo1: g.west, di: g.step, dj: g.step });

/** True if the tile at `z`/`tx`/`ty` touches the grid (with half a point of margin). */
export function tileTouchesGrid(grid: EcmwfGrid, z: number, tx: number, ty: number): boolean {
  const g = latLon(grid);
  const west = g.lo1 - g.di / 2, east = g.lo1 + (g.ni - 0.5) * g.di;
  const north = g.la1 + g.dj / 2, south = g.la1 - (g.nj - 0.5) * g.dj;
  const x0 = lonToPixel(west, z), x1 = lonToPixel(east, z);
  const y0 = latToPixel(north, z), y1 = latToPixel(south, z);
  return (tx + 1) * TILE_SIZE > x0 && tx * TILE_SIZE < x1 && (ty + 1) * TILE_SIZE > y0 && ty * TILE_SIZE < y1;
}

const kindWeights = new Float64Array(5);

/**
 * One tile's palette indices into `out` (256 × 256). False if nothing under
 * it reaches the first color step, with `out` then all zero.
 */
export function renderEcmwfTile(view: EcmwfView, frame: EcmwfFrame, z: number, tx: number, ty: number, out: Uint8Array): boolean {
  out.fill(0);
  if (!tileTouchesGrid(frame.grid, z, tx, ty)) return false;
  const { ni, nj, la1, lo1, di, dj } = latLon(frame.grid);
  const { amount, kind } = frame;

  // Grid coordinates are measured from the points themselves.
  const colA = new Int32Array(TILE_SIZE), colB = new Int32Array(TILE_SIZE), colW = new Float64Array(TILE_SIZE);
  for (let px = 0; px < TILE_SIZE; px++) {
    const fi = (pixelToLon(tx * TILE_SIZE + px + 0.5, z) - lo1) / di;
    const i = Math.floor(fi);
    colA[px] = i >= 0 && i < ni ? i : -1;
    colB[px] = i + 1 >= 0 && i + 1 < ni ? i + 1 : -1;
    colW[px] = fi - i;
  }

  let any = 0;
  for (let py = 0; py < TILE_SIZE; py++) {
    const fj = (la1 - pixelToLat(ty * TILE_SIZE + py + 0.5, z)) / dj;
    const j = Math.floor(fj);
    const wy = fj - j;
    const rowA = j >= 0 && j < nj ? j * ni : -1;
    const rowB = j + 1 >= 0 && j + 1 < nj ? (j + 1) * ni : -1;
    const o = py * TILE_SIZE;
    for (let px = 0; px < TILE_SIZE; px++) {
      const ca = colA[px], cb = colB[px], wx = colW[px];
      const ia = rowA >= 0 && ca >= 0 ? rowA + ca : -1;
      const ib = rowA >= 0 && cb >= 0 ? rowA + cb : -1;
      const ic = rowB >= 0 && ca >= 0 ? rowB + ca : -1;
      const id = rowB >= 0 && cb >= 0 ? rowB + cb : -1;
      const ka = ia >= 0 ? kind[ia] : 0, kb = ib >= 0 ? kind[ib] : 0, kc = ic >= 0 ? kind[ic] : 0, kd = id >= 0 ? kind[id] : 0;
      if ((ka | kb | kc | kd) === 0) continue;

      const wa = (1 - wx) * (1 - wy), wb = wx * (1 - wy), wc = (1 - wx) * wy, wd = wx * wy;
      const mm =
        (ka ? wa * amount[ia] : 0) + (kb ? wb * amount[ib] : 0) + (kc ? wc * amount[ic] : 0) + (kd ? wd * amount[id] : 0);
      const w = kindWeights.fill(0);
      w[ka] += wa;
      w[kb] += wb;
      w[kc] += wc;
      w[kd] += wd;
      let best = RAIN;
      for (let k = SNOW; k <= ICE; k++) if (w[k] > w[best]) best = k;
      const v = ecmwfPaletteIndex(view, mm, best);
      out[o + px] = v;
      any |= v;
    }
  }
  return any !== 0;
}
