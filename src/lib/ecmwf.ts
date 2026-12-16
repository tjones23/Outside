import type { CcsdsField } from "./ccsds";

/**
 * ECMWF's IFS forecast — precipitation out to ten days, for the map.
 *
 * ECMWF (the European Centre for Medium-Range Weather Forecasts) publishes
 * its high-resolution model free and keyless as open data (CC BY 4.0): a
 * 0.25° global grid, runs at 00z and 12z every 3 hours to 144 h and every 6
 * hours after, now out to 360 h. Each step is one GRIB2 file of ~120 MB
 * holding every field, with a JSON-lines `.index` beside it giving each
 * field's byte range — so Outside asks only for the three it uses, about 2 MB
 * a step:
 *
 * - **tp** — total precipitation, metres of water, accumulated from the start
 *   of the run;
 * - **sf** — snowfall, metres of water equivalent, accumulated the same way;
 * - **ptype** — the precipitation type at that moment (codes below).
 *
 * The fields are packed with CCSDS (template 5.42; see `ccsds.ts`). Each is
 * cut to `ECMWF_BOUNDS` and kept on disk by `sources/ecmwf-store.ts`.
 * Everything here is pure.
 */

export const ECMWF_BASE_URL = "https://data.ecmwf.int/forecasts";
export const ECMWF_ATTRIBUTION = "ECMWF IFS (CC BY 4.0)";
export const ECMWF_ATTRIBUTION_HTML = '<a href="https://www.ecmwf.int/en/forecasts/datasets/open-data">ECMWF IFS</a> (CC BY 4.0)';

/** The fields fetched from each step. */
export const ECMWF_PARAMS = ["tp", "sf", "ptype"] as const;
export type EcmwfParam = (typeof ECMWF_PARAMS)[number];

/** Runs used: 00z and 12z, the ones that reach past four days. */
export const ECMWF_RUN_EVERY_HOURS = 12;
/** How far ahead to draw. The runs go to 360 h; ten days is the useful part. */
export const ECMWF_MAX_STEP = 240;

/** Forecast steps, hours: every 3 to 144, every 6 after. Step 0 is skipped: nothing has accumulated yet. */
export const ECMWF_STEPS: readonly number[] = [
  ...Array.from({ length: 48 }, (_, k) => 3 + 3 * k),
  ...Array.from({ length: (ECMWF_MAX_STEP - 144) / 6 }, (_, k) => 150 + 6 * k),
];

/**
 * The area kept, degrees: the lower 48 and their edges, as for wind. On the
 * 0.25° grid that's 301 × 141 points.
 */
export const ECMWF_BOUNDS = { west: -135, east: -60, south: 20, north: 55 } as const;
export const ECMWF_GRID_STEP = 0.25;

/**
 * How the stored fields are cut and laid out. Bump it whenever that changes:
 * the server then fetches afresh instead of reading files written the old way.
 */
export const ECMWF_STORE_VERSION = 1;

/**
 * ECMWF's precipitation-type codes. There are no others in IFS output; any
 * other value is stored as `PTYPE_MISSING`.
 */
export const PTYPE = {
  none: 0,
  rain: 1,
  freezingRain: 3,
  snow: 5,
  wetSnow: 6,
  rainSnowMix: 7,
  icePellets: 8,
  freezingDrizzle: 12,
} as const;
export const PTYPE_MISSING = 255;
const KNOWN_PTYPES = new Set<number>(Object.values(PTYPE));

// --- Runs and files -------------------------------------------------------------

const pad = (n: number, width = 2) => String(n).padStart(width, "0");

function runParts(run: number): { day: string; hour: string } {
  const d = new Date(run * 1000);
  return { day: `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}`, hour: pad(d.getUTCHours()) };
}

/** `…/20261210/00z/ifs/0p25/oper/20261210000000-240h-oper-fc` — add `.grib2` or `.index`. */
export function ecmwfFileStem(run: number, step: number): string {
  const { day, hour } = runParts(run);
  return `${ECMWF_BASE_URL}/${day}/${hour}z/ifs/0p25/oper/${day}${hour}0000-${step}h-oper-fc`;
}

/** The `count` most recent 00z/12z runs (Unix seconds) at or before `nowMs`, newest first. */
export function recentEcmwfRuns(nowMs: number, count: number): number[] {
  const every = ECMWF_RUN_EVERY_HOURS * 3600;
  const newest = Math.floor(nowMs / 1000 / every) * every;
  return Array.from({ length: count }, (_, k) => newest - k * every);
}

/**
 * The steps of a run worth fetching at `nowMs`: the last one at or before now
 * (the baseline totals from now on are measured from) and every one after.
 */
export function stepsToFetch(run: number, nowMs: number): number[] {
  const now = nowMs / 1000;
  const past = ECMWF_STEPS.filter((step) => run + step * 3600 <= now);
  const from = past.length > 0 ? past[past.length - 1] : 0;
  return ECMWF_STEPS.filter((step) => step >= from);
}

// --- The index --------------------------------------------------------------------

export interface ByteRange {
  offset: number;
  length: number;
}

/**
 * Where each wanted field sits in a step's GRIB2 file, from its `.index`: one
 * JSON object per line, such as
 * `{"param": "tp", "step": "240", "levtype": "sfc", "_offset": 19080845, "_length": 592142, …}`.
 * Throws if a field is missing, or listed for another step.
 */
export function parseEcmwfIndex(text: string, step: number): Record<EcmwfParam, ByteRange> {
  const found: Partial<Record<EcmwfParam, ByteRange>> = {};
  for (const line of text.split("\n")) {
    if (!line.trim()) continue;
    const entry = JSON.parse(line) as { param?: unknown; step?: unknown; levtype?: unknown; _offset?: unknown; _length?: unknown };
    const param = entry.param as EcmwfParam;
    if (!ECMWF_PARAMS.includes(param) || entry.levtype !== "sfc") continue;
    if (String(entry.step) !== String(step)) throw new Error(`ECMWF index lists ${param} for step ${String(entry.step)}, not ${step}`);
    const offset = Number(entry._offset), length = Number(entry._length);
    if (!Number.isSafeInteger(offset) || !Number.isSafeInteger(length) || offset < 0 || length <= 0) {
      throw new Error(`ECMWF index has a bad byte range for ${param}`);
    }
    found[param] = { offset, length };
  }
  const missing = ECMWF_PARAMS.filter((p) => !found[p]);
  if (missing.length > 0) throw new Error(`ECMWF index is missing ${missing.join(", ")}`);
  return found as Record<EcmwfParam, ByteRange>;
}

// --- Cutting to the map -----------------------------------------------------------

/** A field cut to `ECMWF_BOUNDS`, rows north to south. */
export interface EcmwfGrid {
  west: number;
  north: number;
  step: number;
  width: number;
  height: number;
}

export function ecmwfGrid(): EcmwfGrid {
  const { west, east, south, north } = ECMWF_BOUNDS;
  return {
    west,
    north,
    step: ECMWF_GRID_STEP,
    width: Math.round((east - west) / ECMWF_GRID_STEP) + 1,
    height: Math.round((north - south) / ECMWF_GRID_STEP) + 1,
  };
}

const EPSILON = 1e-6;

/**
 * Cuts a global field to `grid`. The grid's points must fall on the field's
 * (same spacing, aligned); longitudes wrap, so a field starting at 180° or
 * 0° both work.
 */
export function cropField(field: CcsdsField, grid: EcmwfGrid = ecmwfGrid()): Float32Array {
  const { ni, nj, la1, lo1, di, dj } = field.grid;
  if (Math.abs(di - grid.step) > EPSILON || Math.abs(dj - grid.step) > EPSILON) {
    throw new Error(`ECMWF field is on a ${di}° grid, not ${grid.step}°`);
  }
  const row0 = (la1 - grid.north) / dj;
  const col0 = (((grid.west - lo1) % 360) + 360) % 360 / di;
  if (Math.abs(row0 - Math.round(row0)) > EPSILON || Math.abs(col0 - Math.round(col0)) > EPSILON) {
    throw new Error("ECMWF field's points don't line up with the map grid");
  }
  const r0 = Math.round(row0), c0 = Math.round(col0);
  if (r0 < 0 || r0 + grid.height > nj) throw new Error("ECMWF field doesn't cover the map's latitudes");
  if (grid.width > ni) throw new Error("ECMWF field is narrower than the map");

  const out = new Float32Array(grid.width * grid.height);
  for (let y = 0; y < grid.height; y++) {
    const source = (r0 + y) * ni;
    for (let x = 0; x < grid.width; x++) out[y * grid.width + x] = field.values[source + ((c0 + x) % ni)];
  }
  return out;
}

/** Precipitation types as codes, one byte each; anything unknown becomes `PTYPE_MISSING`. */
export function ptypeCodes(values: Float32Array): Uint8Array {
  const out = new Uint8Array(values.length);
  for (let k = 0; k < values.length; k++) {
    const code = Math.round(values[k]);
    out[k] = KNOWN_PTYPES.has(code) ? code : PTYPE_MISSING;
  }
  return out;
}

// --- One step, as stored ----------------------------------------------------------

/** One forecast step, cut to the map. */
export interface EcmwfStep {
  /** Total precipitation since the run started, millimetres of water. */
  tp: Float32Array;
  /** Snowfall since the run started, millimetres of water equivalent. */
  sf: Float32Array;
  /** Precipitation type at the step's time: `PTYPE` codes. */
  ptype: Uint8Array;
}

/** ECMWF writes metres; millimetres read better and keep float32 precision where it matters. */
export function toMillimetres(metres: Float32Array): Float32Array {
  const out = new Float32Array(metres.length);
  // Packing leaves dust a hair below zero; there's no negative rain.
  for (let k = 0; k < metres.length; k++) out[k] = Math.max(0, metres[k] * 1000);
  return out;
}

/** A step as bytes: tp then sf as little-endian float32, then ptype, all on `grid`. */
export function encodeStep(step: EcmwfStep): Uint8Array {
  const n = step.ptype.length;
  if (step.tp.length !== n || step.sf.length !== n) throw new Error("ECMWF step fields differ in size");
  const out = new Uint8Array(n * 9);
  const dv = new DataView(out.buffer);
  for (let k = 0; k < n; k++) {
    dv.setFloat32(k * 4, step.tp[k], true);
    dv.setFloat32(n * 4 + k * 4, step.sf[k], true);
  }
  out.set(step.ptype, n * 8);
  return out;
}

/**
 * The stored steps either side of `hour` and how far it lies between them
 * (0 at `a`, 1 at `b`); `a === b` when `hour` is a step. Null before the
 * first step or past the last.
 */
export function bracketHour(hour: number): { a: number; b: number; t: number } | null {
  if (ECMWF_STEPS.includes(hour)) return { a: hour, b: hour, t: 0 };
  const b = ECMWF_STEPS.findIndex((s) => s > hour);
  if (b <= 0) return null;
  const lo = ECMWF_STEPS[b - 1], hi = ECMWF_STEPS[b];
  return { a: lo, b: hi, t: (hour - lo) / (hi - lo) };
}

/**
 * A step between two stored ones, `t` of the way from `a` to `b`. The
 * accumulations are taken as falling evenly over the hours between; the type
 * is `b`'s, since it describes the period's end.
 */
export function interpolateStep(a: EcmwfStep, b: EcmwfStep, t: number): EcmwfStep {
  const n = a.tp.length;
  const tp = new Float32Array(n), sf = new Float32Array(n);
  for (let k = 0; k < n; k++) {
    tp[k] = a.tp[k] + (b.tp[k] - a.tp[k]) * t;
    sf[k] = a.sf[k] + (b.sf[k] - a.sf[k]) * t;
  }
  return { tp, sf, ptype: b.ptype };
}

export function decodeStep(bytes: Uint8Array, points: number): EcmwfStep {
  if (bytes.length !== points * 9) throw new Error(`ECMWF step is ${bytes.length} bytes, not ${points * 9}`);
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const tp = new Float32Array(points), sf = new Float32Array(points);
  for (let k = 0; k < points; k++) {
    tp[k] = dv.getFloat32(k * 4, true);
    sf[k] = dv.getFloat32(points * 4 + k * 4, true);
  }
  return { tp, sf, ptype: bytes.slice(points * 8) };
}
