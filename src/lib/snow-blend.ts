import { BLEND_MODELS, weightAt, type BlendModel, type DeterministicRun, type ModelRun, type SurfaceSeries } from "./openmeteo";
import { columnMax, snowRatio, snowShare, standardPressure, warmestAloft, type Level } from "./snow-ratio";
import { precipFactor, weightFactor } from "./snow-verify";
import type { BlendDay, BlendHour, BlendModelTotal, BlendSpan, BlendVerification, ElevationBand, SnowBlend, SnowKind } from "./types";

/**
 * The snow blend: every model's precipitation turned into snow with
 * Outside's own snow ratio (`snow-ratio.ts`), then averaged with weights that
 * shift as the forecast reaches further out (`openmeteo.ts`).
 *
 * Work happens in half-days — 6 AM to 6 PM and 6 PM to 6 AM at the spot,
 * matching the NWS rows above it on the page — because models report at
 * different steps (HRRR hourly, AIFS every 6 hours), and a half-day total is
 * comparable across all of them where an hour isn't.
 *
 * The range for each day is the lowest to highest of the individual models,
 * plus each ensemble's 10th to 90th percentile: where the models disagree,
 * the range is wide, and that is the honest forecast.
 *
 * Height comes first. Each model's precipitation is corrected by how its
 * recent forecasts compared with nearby gauges (`snow-verify.ts`), and its
 * weight by how well it did against the other models. For a resort the same
 * runs are worked out again at its base and summit: temperatures moved by
 * the standard lapse rate (so the rain/snow line and snow ratio follow the
 * height), and precipitation by the gradient fitted across the gauges'
 * heights — a summit 2,000 ft above mid-mountain can get far more than the
 * models' smoothed terrain shows.
 */

const HOUR = 3600_000;
const MM_PER_IN = 25.4;
/** Open-Meteo's snowfall assumes 7 cm of snow per 10 mm of water. */
const SNOW_CM_PER_MM = 0.7;

type Series = (number | null)[];

// --- Time ------------------------------------------------------------------------

const formatters = new Map<string, Intl.DateTimeFormat>();

/** The local date and hour of `ms` at the spot. */
export function localParts(ms: number, timeZone: string): { date: string; hour: number } {
  let f = formatters.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23" });
    formatters.set(timeZone, f);
  }
  const parts = Object.fromEntries(f.formatToParts(new Date(ms)).map((p) => [p.type, p.value]));
  return { date: `${parts.year}-${parts.month}-${parts.day}`, hour: Number(parts.hour) % 24 };
}

export function previousDate(date: string): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) - 24 * HOUR).toISOString().slice(0, 10);
}

interface Bucket {
  /** The row it belongs to: the local date its 6 AM–6 AM day starts on. */
  date: string;
  half: "day" | "night";
  /** Indexes into the shared hourly axis. */
  hours: number[];
  /** Unix ms of the middle of the half-day, for its weights. */
  mid: number;
}

/**
 * Half-days from the current hour to the end of the forecast. A last
 * half-day the forecast doesn't reach the end of is dropped: a partial total
 * would read as a small forecast.
 */
export function buildBuckets(times: number[], timeZone: string, now: number): Bucket[] {
  const buckets: Bucket[] = [];
  const nowHour = Math.floor(now / HOUR) * HOUR;
  let lastHour = -1;
  times.forEach((t, i) => {
    if (t < nowHour) return;
    const { date, hour } = localParts(t, timeZone);
    const half = hour >= 6 && hour < 18 ? "day" : "night";
    const rowDate = hour < 6 ? previousDate(date) : date;
    const last = buckets.at(-1);
    if (last && last.date === rowDate && last.half === half) last.hours.push(i);
    else buckets.push({ date: rowDate, half, hours: [i], mid: 0 });
    lastHour = hour;
  });
  if (buckets.length > 0 && lastHour !== 5 && lastHour !== 17) buckets.pop();
  for (const b of buckets) b.mid = (times[b.hours[0]] + times[b.hours.at(-1)!] + HOUR) / 2;
  return buckets;
}

// --- Hourly snow, per run ----------------------------------------------------------

/** One run (or ensemble member) as inches per hour on the shared axis. */
export interface Hourly {
  snow: Series;
  swe: Series;
  precip: Series;
  /** Precipitation that isn't snow falling into air at or below freezing: sleet and freezing rain. */
  ice: Series;
  tempC: Series;
  /** 10 m wind and gusts, m/s; gusts only from deterministic runs. */
  windMs: Series;
  gustMs: Series;
}

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const s = [...values].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

function levelsAt(run: DeterministicRun, i: number): Level[] {
  const out: Level[] = [];
  for (const l of run.levels) {
    const t = l.tempC[i];
    if (t !== null) out.push({ hPa: l.hPa, tempC: t });
  }
  return out;
}

/**
 * The runs moved to another height: every temperature shifted by the lapse
 * rate, surface pressure scaled (so the right levels are underground), and
 * each model's precipitation multiplied by its correction there.
 */
export interface Adjust {
  tempShiftC: number;
  pressureScale: number;
  precip: (key: string) => number;
  /** The rain/snow line's shift, learned from what nearby gauges saw fall. */
  phaseShiftC: number;
}

export const NO_ADJUST: Adjust = { tempShiftC: 0, pressureScale: 1, precip: () => 1, phaseShiftC: 0 };

/** The standard atmosphere's 6.5 °C per km. */
const LAPSE_C_PER_M = 0.0065;
const M_PER_FT = 0.3048;

/** From the height the runs are for to `dzFt` above it, with `verification`'s corrections (or none). */
export function adjustFor(verification: BlendVerification | null, fromM: number, dzFt: number): Adjust {
  const dzM = dzFt * M_PER_FT;
  return {
    tempShiftC: -LAPSE_C_PER_M * dzM,
    pressureScale: standardPressure(fromM + dzM) / standardPressure(fromM),
    precip: (key) => precipFactor(verification, key, dzFt),
    phaseShiftC: verification?.type?.phaseShiftC ?? 0,
  };
}

function surfaceAt(run: DeterministicRun, i: number, adjust: Adjust): number {
  return (run.surfaceHPa[i] ?? standardPressure(run.elevation ?? 0)) * adjust.pressureScale;
}

/** A run's own column at hour `i`: the warmest level the flakes fall through, and the warmest aloft. */
export function columnAt(run: DeterministicRun, i: number): { col: number | null; aloft: number | null } {
  const levels = levelsAt(run, i);
  const surface = surfaceAt(run, i, NO_ADJUST);
  return { col: columnMax(levels, surface, run.tempC[i]), aloft: warmestAloft(levels, surface) };
}

const shifted = (t: number | null, adjust: Adjust) => (t === null ? null : t + adjust.tempShiftC);

/**
 * The models' consensus column, hour by hour: the median warmest level and
 * warmest layer aloft among models that have levels. Models without levels
 * (NBM, the ensembles here) borrow it, which beats guessing from 2 m alone.
 */
function consensusColumn(runs: DeterministicRun[], index: Map<number, number>[], axis: number[], adjust: Adjust) {
  const col: Series = [];
  const aloft: Series = [];
  axis.forEach((t, h) => {
    const cols: number[] = [];
    const alofts: number[] = [];
    runs.forEach((run, r) => {
      const i = index[r].get(t);
      if (i === undefined) return;
      const levels = levelsAt(run, i);
      const surface = surfaceAt(run, i, adjust);
      const c = columnMax(levels, surface, shifted(run.tempC[i], adjust));
      const a = warmestAloft(levels, surface);
      if (c !== null) cols.push(c);
      if (a !== null) alofts.push(a);
    });
    col[h] = median(cols);
    aloft[h] = median(alofts);
  });
  return { col, aloft };
}

/** Snow from one hour of one run. */
function hourSnow(
  s: SurfaceSeries,
  i: number,
  column: { col: number | null; aloft: number | null },
  adjust: Adjust,
  factor: number,
): { snow: number; swe: number; precip: number; ice: number } | null {
  const raw = s.precipMm[i];
  if (raw === null) return null;
  const precipMm = raw * factor;
  const tempC = shifted(s.tempC[i], adjust);
  const snowCm = s.snowfallCm[i] === null ? null : s.snowfallCm[i]! * factor;
  const modelShare = snowCm !== null && precipMm > 0 ? Math.min(1, snowCm / SNOW_CM_PER_MM / precipMm) : null;
  const share = precipMm > 0 ? snowShare({ tempC, rh: s.rh[i], warmestAloftC: column.aloft, modelShare, shiftC: adjust.phaseShiftC }) : 0;
  const colMax = column.col !== null ? Math.max(column.col, tempC ?? -Infinity) : tempC;
  const ratio = colMax !== null ? snowRatio(colMax, s.windMs[i]) : 10;
  const sweMm = precipMm * share;
  const iceMm = tempC !== null && tempC <= 0 ? precipMm - sweMm : 0;
  return { snow: (sweMm * ratio) / MM_PER_IN, swe: sweMm / MM_PER_IN, precip: precipMm / MM_PER_IN, ice: iceMm / MM_PER_IN };
}

function hourly(
  s: SurfaceSeries,
  index: Map<number, number>,
  axis: number[],
  column: (h: number, i: number) => { col: number | null; aloft: number | null },
  adjust: Adjust,
  factor: number,
  gustMs: Series | null = null,
): Hourly {
  const out: Hourly = { snow: [], swe: [], precip: [], ice: [], tempC: [], windMs: [], gustMs: [] };
  axis.forEach((t, h) => {
    const i = index.get(t);
    const r = i === undefined ? null : hourSnow(s, i, column(h, i), adjust, factor);
    out.snow[h] = r?.snow ?? null;
    out.swe[h] = r?.swe ?? null;
    out.precip[h] = r?.precip ?? null;
    out.ice[h] = r?.ice ?? null;
    out.tempC[h] = i === undefined ? null : shifted(s.tempC[i], adjust);
    out.windMs[h] = i === undefined ? null : s.windMs[i];
    out.gustMs[h] = i === undefined || gustMs === null ? null : gustMs[i];
  });
  return out;
}

// --- Half-day totals ---------------------------------------------------------------

type Amount = "snow" | "swe" | "precip" | "ice";
const AMOUNTS: readonly Amount[] = ["snow", "swe", "precip", "ice"];

/**
 * A run's total over a half-day, or null unless it covers it. Six-hourly
 * models may leave hours between their steps empty, so a gap of up to five
 * hours at either end still counts as covered; missing hours count as zero.
 */
function bucketTotal(series: Series, b: Bucket, span: { first: number; last: number } | null): number | null {
  if (!span) return null;
  if (span.first > b.hours[0] + 5 || span.last < b.hours.at(-1)! - 5) return null;
  let total = 0;
  let any = false;
  for (const h of b.hours) {
    const v = series[h];
    if (v !== null) {
      total += v;
      any = true;
    }
  }
  return any ? total : null;
}

function dataSpan(series: Series): { first: number; last: number } | null {
  const first = series.findIndex((v) => v !== null);
  if (first < 0) return null;
  let last = series.length - 1;
  while (series[last] === null) last--;
  return { first, last };
}

/** Per model, per half-day: totals of snow, water and precipitation. */
interface ModelBuckets {
  model: BlendModel;
  /** One entry for a deterministic model, one per member for an ensemble. */
  snow: (number | null)[][];
  swe: (number | null)[][];
  precip: (number | null)[][];
  ice: (number | null)[][];
  /** Deterministic only: [max, min] °C in each half-day. */
  temp: ([number, number] | null)[];
}

function totals(runs: Hourly[], buckets: Bucket[]) {
  const pick = (key: Amount) =>
    runs.map((r) => {
      const span = dataSpan(r[key]);
      return buckets.map((b) => bucketTotal(r[key], b, span));
    });
  return { snow: pick("snow"), swe: pick("swe"), precip: pick("precip"), ice: pick("ice") };
}

function tempRange(run: Hourly, b: Bucket): [number, number] | null {
  const temps = b.hours.map((h) => run.tempC[h]).filter((t): t is number => t !== null);
  return temps.length === 0 ? null : [Math.max(...temps), Math.min(...temps)];
}

// --- Blending ------------------------------------------------------------------------

function percentile(sorted: number[], p: number): number {
  const x = (sorted.length - 1) * p;
  const lo = Math.floor(x);
  const hi = Math.ceil(x);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (x - lo);
}

/** Members that cover every half-day in `idx`, each summed. Null unless at least half the members do. */
function memberSums(values: (number | null)[][], idx: number[]): number[] | null {
  const sums: number[] = [];
  for (const member of values) {
    let total = 0;
    let ok = true;
    for (const b of idx) {
      const v = member[b];
      if (v === null) {
        ok = false;
        break;
      }
      total += v;
    }
    if (ok) sums.push(total);
  }
  return sums.length > 0 && sums.length * 2 >= values.length ? sums : null;
}

const round1 = (n: number) => Math.round(n * 10) / 10;
const round2 = (n: number) => Math.round(n * 100) / 100;

/** A model's weight at a lead: its starting curve times what verification learned. */
type Weigh = (model: BlendModel, leadHours: number) => number;

/** Each model's (or ensemble's mean) value per half-day, and its weight there. */
function blendBucket(models: ModelBuckets[], key: Amount, b: number, leadHours: number, weigh: Weigh): number | null {
  let sum = 0;
  let weights = 0;
  let plain = 0;
  let count = 0;
  for (const m of models) {
    const sums = memberSums(m[key], [b]);
    if (!sums) continue;
    const value = sums.reduce((a, c) => a + c, 0) / sums.length;
    const w = weigh(m.model, leadHours);
    sum += w * value;
    weights += w;
    plain += value;
    count++;
  }
  if (count === 0) return null;
  // Only zero-weight models left (ensembles before day 5 with nothing else): a plain mean beats nothing.
  return weights > 0 ? sum / weights : plain / count;
}

function blendTemp(models: ModelBuckets[], b: number, leadHours: number, which: 0 | 1, weigh: Weigh): number | null {
  let sum = 0;
  let weights = 0;
  for (const m of models) {
    const t = m.temp[b];
    if (!t) continue;
    const w = weigh(m.model, leadHours);
    sum += w * t[which];
    weights += w;
  }
  return weights > 0 ? sum / weights : null;
}

const toF = (c: number | null) => (c === null ? null : Math.round((c * 9) / 5 + 32));
const toMph = (ms: number | null) => (ms === null ? null : Math.round(ms * 2.23694));

/** The models' totals over some half-days, and the range they span. */
function span(models: ModelBuckets[], idx: number[], blended: (number | null)[]): BlendSpan {
  const parts = idx.map((b) => blended[b]);
  const snowIn = parts.every((p) => p !== null) ? round1((parts as number[]).reduce((a, c) => a + c, 0)) : null;
  const totalsOut: BlendModelTotal[] = [];
  const ends: number[] = [];
  for (const m of models) {
    const sums = memberSums(m.snow, idx);
    if (!sums) continue;
    if (m.model.kind === "deterministic") {
      totalsOut.push({ key: m.model.key, snowIn: round1(sums[0]) });
      ends.push(sums[0]);
    } else {
      const sorted = [...sums].sort((a, b) => a - b);
      const p10 = percentile(sorted, 0.1);
      const p90 = percentile(sorted, 0.9);
      const mean = sums.reduce((a, c) => a + c, 0) / sums.length;
      totalsOut.push({ key: m.model.key, snowIn: round1(mean), p10In: round1(p10), p90In: round1(p90), members: sums.length });
      ends.push(p10, p90);
    }
  }
  return {
    snowIn,
    lowIn: ends.length > 0 ? round1(Math.min(...ends)) : null,
    highIn: ends.length > 0 ? round1(Math.max(...ends)) : null,
    models: totalsOut,
  };
}

/** Every run's hourly snow on the reference run's hour axis. */
export interface ModelHours {
  axis: number[];
  timezone: string;
  elevation: number | null;
  /** One series for a deterministic model, one per member for an ensemble. */
  models: { model: BlendModel; series: Hourly[] }[];
}

/**
 * Each run's precipitation turned into snow hour by hour, with its own
 * column where it has upper-air temperatures and the models' consensus
 * where it doesn't. `runs` must all be for the same spot; at least one is
 * needed. `adjust` moves them to another height and corrects their
 * precipitation.
 */
export function modelHours(runs: ModelRun[], adjust: Adjust = NO_ADJUST): ModelHours {
  // The longest run sets the hours: short-range models are only asked for the days they have.
  const longest = (list: ModelRun[]) => list.reduce((a, b) => (b.times.length > a.times.length ? b : a));
  const deterministicRuns = runs.filter((r) => r.kind === "deterministic");
  const reference = deterministicRuns.length > 0 ? longest(deterministicRuns) : runs[0];
  if (!reference) throw new Error("no model answered");
  const axis = reference.times;
  const indexOf = (times: number[]) => new Map(times.map((t, i) => [t, i]));

  const deterministic = runs.filter((r): r is DeterministicRun => r.kind === "deterministic");
  const detIndex = deterministic.map((r) => indexOf(r.times));
  const consensus = consensusColumn(deterministic, detIndex, axis, adjust);
  const fromConsensus = (h: number) => ({ col: consensus.col[h], aloft: consensus.aloft[h] });
  const byKey = new Map(BLEND_MODELS.map((m) => [m.key, m]));

  const models: ModelHours["models"] = [];
  for (const run of runs) {
    const model = byKey.get(run.key);
    if (!model) continue;
    const index = indexOf(run.times);
    const factor = adjust.precip(model.key);
    if (run.kind === "deterministic") {
      const own = (h: number, i: number) => {
        const levels = levelsAt(run, i);
        const surface = surfaceAt(run, i, adjust);
        const col = columnMax(levels, surface, shifted(run.tempC[i], adjust));
        const aloft = warmestAloft(levels, surface);
        return { col: col ?? consensus.col[h], aloft: col !== null ? aloft : consensus.aloft[h] };
      };
      models.push({ model, series: [hourly(run, index, axis, own, adjust, factor, run.gustMs)] });
    } else {
      models.push({ model, series: run.members.map((member) => hourly(member, index, axis, fromConsensus, adjust, factor)) });
    }
  }
  return { axis, timezone: reference.timezone, elevation: reference.elevation, models };
}

const sumOf = (values: (number | null)[], idx: number[]) => {
  const parts = idx.map((b) => values[b]);
  return parts.every((p) => p !== null) ? (parts as number[]).reduce((a, c) => a + c, 0) : null;
};

const PERIODS = [
  { label: "Next 5 days", from: 0, to: 5 },
  { label: "Days 6–10", from: 5, to: 10 },
  { label: "Days 11–15", from: 10, to: 15 },
];

// --- Snow type -----------------------------------------------------------------------

/** At least this share of the water falling as something other than snow makes it a mix… */
export const MIX_SHARE = 0.25;
/** …as does this share falling as sleet or freezing rain. */
export const ICE_SHARE = 0.1;
/** Snow below this ratio is wet and heavy (it rounds to 10:1 or less): Kuchera's column near −1 °C or warmer. */
export const HEAVY_RATIO = 10.5;
/** Less snow than this in a half-day, or an hour, has no type worth showing. */
export const KIND_MIN_HALF_DAY_IN = 0.1;
export const KIND_MIN_HOUR_IN = 0.01;

/**
 * What kind of snow some blended totals are: a mix when enough of the water
 * comes as rain, sleet or freezing rain; otherwise heavy or powder by the
 * snow ratio. Null without enough snow to call it anything.
 */
export function snowKind(a: Record<Amount, number | null>, minSnowIn: number): SnowKind | null {
  const { snow, swe, precip, ice } = a;
  if (snow === null || swe === null || precip === null || snow < minSnowIn || swe <= 0 || precip <= 0) return null;
  const notSnow = Math.max(0, precip - swe) / precip;
  if (notSnow >= MIX_SHARE || (ice ?? 0) / precip >= ICE_SHARE) return "mix";
  return snow / swe < HEAVY_RATIO ? "heavy" : "powder";
}

// --- Hour by hour ----------------------------------------------------------------------

/**
 * A stepped series as hourly: each value is the total since the step before,
 * so it is spread evenly over those hours (up to six). Hourly runs pass
 * through unchanged; three- and six-hourly ones stop looking like spikes.
 */
export function spreadSteps(series: Series): Series {
  const out: Series = series.map(() => null);
  let prev = -1;
  series.forEach((v, h) => {
    if (v === null) return;
    const from = prev < 0 ? h : Math.max(prev + 1, h - 5);
    for (let k = from; k <= h; k++) out[k] = v / (h - from + 1);
    prev = h;
  });
  return out;
}

function weightedMean(parts: { w: number; v: number }[]): number | null {
  if (parts.length === 0) return null;
  const weights = parts.reduce((a, p) => a + p.w, 0);
  // Only zero-weight models here: a plain mean beats nothing, as for the half-days.
  if (weights <= 0) return parts.reduce((a, p) => a + p.v, 0) / parts.length;
  return parts.reduce((a, p) => a + p.w * p.v, 0) / weights;
}

type Weather = "tempC" | "windMs" | "gustMs";
const WEATHER: readonly Weather[] = ["tempC", "windMs", "gustMs"];
const isAmount = (key: Amount | Weather): key is Amount => (AMOUNTS as readonly string[]).includes(key);

/** The blend hour by hour: each model (an ensemble by its members' mean) weighted at that hour's lead. */
function blendHours(hours: ModelHours["models"], axis: number[], now: number, weigh: Weigh) {
  const spread = hours.map(({ model, series }) => ({
    model,
    members: series.map((s) => ({
      snow: spreadSteps(s.snow),
      swe: spreadSteps(s.swe),
      precip: spreadSteps(s.precip),
      ice: spreadSteps(s.ice),
      tempC: s.tempC,
      windMs: s.windMs,
      gustMs: s.gustMs,
    })),
  }));
  const out: Record<Amount | Weather, Series> = { snow: [], swe: [], precip: [], ice: [], tempC: [], windMs: [], gustMs: [] };
  axis.forEach((t, h) => {
    const lead = Math.max(0, (t - now) / HOUR);
    for (const key of [...AMOUNTS, ...WEATHER] as const) {
      const parts: { w: number; v: number }[] = [];
      for (const m of spread) {
        // Temperature and wind from the deterministic runs, as for the half-days' highs and lows.
        if (!isAmount(key) && m.model.kind !== "deterministic") continue;
        const values = m.members.map((s) => s[key][h]).filter((v): v is number => v !== null);
        if (values.length === 0) continue;
        parts.push({ w: weigh(m.model, lead), v: values.reduce((a, c) => a + c, 0) / values.length });
      }
      out[key][h] = weightedMean(parts);
    }
  });
  return out;
}

/**
 * A half-day's hours, scaled so they add up to the half-day's blend: the
 * hours give the timing, the half-day the total, so the chart and the row
 * above it always agree.
 */
function bucketHours(b: Bucket, bi: number, axis: number[], timezone: string, hourly: ReturnType<typeof blendHours>, halfDay: Record<Amount, (number | null)[]>): BlendHour[] {
  const scaled = {} as Record<Amount, number[]>;
  for (const key of AMOUNTS) {
    const raw = b.hours.map((h) => hourly[key][h] ?? 0);
    const sum = raw.reduce((a, c) => a + c, 0);
    const target = halfDay[key][bi];
    if (target === null) scaled[key] = raw;
    else if (sum > 0) scaled[key] = raw.map((v) => (v * target) / sum);
    else scaled[key] = raw.map(() => target / raw.length);
  }
  return b.hours.map((h, k) => {
    const a = { snow: scaled.snow[k], swe: scaled.swe[k], precip: scaled.precip[k], ice: scaled.ice[k] };
    return {
      time: axis[h],
      hour: localParts(axis[h], timezone).hour,
      snowIn: round2(a.snow),
      precipIn: round2(a.precip),
      rainIn: round2(Math.max(0, a.precip - a.swe)),
      kind: snowKind(a, KIND_MIN_HOUR_IN),
      tempF: toF(hourly.tempC[h]),
      windMph: toMph(hourly.windMs[h]),
      gustMph: toMph(hourly.gustMs[h]),
    };
  });
}

// --- At one height -------------------------------------------------------------------

/** Every model's half-day totals and their weighted blend, at one height. */
function blendAt(runs: ModelRun[], now: number, adjust: Adjust, weigh: Weigh) {
  const { axis, timezone, elevation, models: hours } = modelHours(runs, adjust);
  const buckets = buildBuckets(axis, timezone, now);
  const models: ModelBuckets[] = hours.map(({ model, series }) => ({
    model,
    ...totals(series, buckets),
    temp: model.kind === "deterministic" ? buckets.map((b) => tempRange(series[0], b)) : buckets.map(() => null),
  }));

  const lead = (b: Bucket) => Math.max(0, (b.mid - now) / HOUR);
  const blendOf = (key: Amount) => buckets.map((b, i) => blendBucket(models, key, i, lead(b), weigh));
  const halfDay = { snow: blendOf("snow"), swe: blendOf("swe"), precip: blendOf("precip"), ice: blendOf("ice") };
  const hourly = blendHours(hours, axis, now, weigh);

  // Rows: a day half-day and the night after it; the first may be a night alone.
  const rows: number[][] = [];
  buckets.forEach((b, i) => {
    const last = rows.at(-1);
    if (last && buckets[last[0]].date === b.date) last.push(i);
    else rows.push([i]);
  });

  const kindOf = (b: number | undefined) =>
    b === undefined
      ? null
      : snowKind({ snow: halfDay.snow[b], swe: halfDay.swe[b], precip: halfDay.precip[b], ice: halfDay.ice[b] }, KIND_MIN_HALF_DAY_IN);
  const { snow, swe, precip } = halfDay;

  const days: BlendDay[] = rows.slice(0, 15).map((idx) => {
    const dayB = idx.find((b) => buckets[b].half === "day");
    const nightB = idx.find((b) => buckets[b].half === "night");
    const s = span(models, idx, snow);
    const w = sumOf(swe, idx);
    const p = sumOf(precip, idx);
    return {
      date: buckets[idx[0]].date,
      nightOnly: dayB === undefined,
      ...s,
      dayIn: dayB === undefined || snow[dayB] === null ? null : round1(snow[dayB]!),
      nightIn: nightB === undefined || snow[nightB] === null ? null : round1(snow[nightB]!),
      dayKind: kindOf(dayB),
      nightKind: kindOf(nightB),
      precipIn: p === null ? null : round2(p),
      ratio: s.snowIn !== null && w !== null && w >= 0.02 ? Math.round(s.snowIn / w) : null,
      high: dayB === undefined ? null : toF(blendTemp(models, dayB, lead(buckets[dayB]), 0, weigh)),
      low: nightB === undefined ? null : toF(blendTemp(models, nightB, lead(buckets[nightB]), 1, weigh)),
      hours: idx.flatMap((b) => bucketHours(buckets[b], b, axis, timezone, hourly, halfDay)),
    };
  });

  const periods = PERIODS.filter((p) => rows.length >= p.to).map((p) => ({
    label: p.label,
    ...span(models, rows.slice(p.from, p.to).flat(), snow),
  }));

  return { timezone, elevation, days, periods };
}

/** A resort's base or summit, to work the blend out at as well. */
export interface BandRequest {
  label: string;
  elevationFt: number;
}

export interface BlendOptions {
  /** How the models have done nearby; null leaves the starting weights and corrects only for height. */
  verification?: BlendVerification | null;
  /** Other heights on the same mountain. */
  bands?: BandRequest[];
}

const FT_PER_M = 3.2808;

/**
 * The blend for a spot from whichever models answered. `runs` must all be
 * for the same spot; at least one is needed.
 */
export function buildBlend(runs: ModelRun[], now: number, failed: string[] = [], options: BlendOptions = {}): SnowBlend {
  const verification = options.verification ?? null;
  const weigh: Weigh = (model, leadHours) => weightAt(model.weight, leadHours) * weightFactor(verification, model.key, leadHours);
  const here = runs.find((r) => r.kind === "deterministic")?.elevation ?? runs[0]?.elevation ?? null;
  // Verification is worked out for the blend's own height; any other is a step up or down from it.
  const offset = verification && here !== null ? here * FT_PER_M - verification.targetFt : 0;
  const atFt = (dzFt: number) => adjustFor(verification, here ?? 0, dzFt + offset);

  const { timezone, elevation, days, periods } = blendAt(runs, now, atFt(0), weigh);

  const bands: ElevationBand[] =
    here === null
      ? []
      : (options.bands ?? []).map((band) => {
          const at = blendAt(runs, now, atFt(band.elevationFt - here * FT_PER_M), weigh);
          return { label: band.label, elevationFt: Math.round(band.elevationFt), days: at.days, periods: at.periods };
        });

  return {
    timezone,
    elevationM: elevation,
    days,
    periods,
    loaded: runs.map((r) => r.key),
    failed,
    bands,
    verification,
  };
}
