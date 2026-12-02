import { VERIFY_DAYS, type DeterministicRun } from "./openmeteo";
import { columnAt, MIX_SHARE } from "./snow-blend";
import { MAX_RATIO, MIN_RATIO, RAIN_WET_BULB, SNOW_WET_BULB, snowRatio, snowShare } from "./snow-ratio";
import { stationTime, type DailyChange, type SnotelStation } from "./snotel";
import type { TypeVerification } from "./types";

/**
 * Learning the rain/snow line from what nearby gauges saw fall.
 *
 * `snow-verify.ts` learns how much water each model gets wrong. This checks
 * the other half: what the blend's physics (`snow-ratio.ts`) makes of that
 * water. A SNOTEL station's gauge catches rain and snow alike, while its
 * depth sensor only rises for snow: water with no new depth, onto snow
 * already on the ground, was rain; new depth was snow, and the share of the
 * water that went into the snowpack is the snow share. (Bare ground is left
 * out: snow can melt there as it lands and pass for rain.)
 *
 * Each gauge's last 30 days of ECMWF IFS hours (near-analysis temperatures,
 * not forecasts: this checks the physics, not the forecast) are run through
 * the same rain/snow split, and the wet-bulb line between them is moved to
 * fit. Dry continental air can keep snow falling a degree warmer than the
 * default; a maritime range can turn to rain a degree colder. The shift is
 * pulled toward none in proportion to how little there was to learn from,
 * and kept within ±2 °C, so a dry month or one odd gauge changes little. The
 * window rolls, so it follows the season.
 *
 * **The snow ratio is measured but not learned.** New depth over new water
 * is the gauge's snow ratio, and it is reported beside what the physics
 * gave. But a depth sensor reads new snow pressed into the pack below it, so
 * gauges run denser than the snowboards that Kuchera's ratio — and every
 * resort's report — are measured on: in a first check, gauges in Utah,
 * Colorado and Washington all came in near 60% of Kuchera. Scaling the
 * forecast by that would cut every total by a third for a difference in
 * measuring, not in the snow. It is kept to show, and as the record a
 * board-measured source could calibrate against later.
 */
const DAY = 24 * 3600_000;
const MM_PER_IN = 25.4;
const SNOW_CM_PER_MM = 0.7;

/** A day counts when this much water fell, inches. */
const WET_IN = 0.1;
/** Rain is only called when this much fell without new depth; less could be snow that settled. */
const RAIN_IN = 0.2;
/**
 * …and only onto this much snow already on the ground. On bare ground early
 * in the season, snow can melt as it lands and look just like rain.
 */
const GROUND_IN = 2;
/** Depth below this rise is no new snow; at or above it, snow. */
const NO_SNOW_DEPTH_IN = 0.5;
const NEW_SNOW_DEPTH_IN = 1;
/** A ratio is only measured from this much new water, and only on a day that was mostly snow. */
const RATIO_WATER_IN = 0.2;
const RATIO_MIN_SHARE = 0.75;
/** A model day needs this many of its 24 hours. */
const MIN_HOURS = 20;
/** Water at which a day counts fully. */
const FULL_WEIGHT_IN = 0.5;

/** How firmly "no change" holds: as if this many full-weight days agreed with it. */
const PHASE_PRIOR = 2;
export const MAX_PHASE_SHIFT_C = 2;

const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));
const round = (n: number, places: number) => Math.round(n * 10 ** places) / 10 ** places;

/** A gauge, its daily changes, and the model's hours there; null where the model request failed. */
export interface TypeGaugeInput {
  station: SnotelStation;
  changes: Map<string, DailyChange>;
  hindcast: DeterministicRun | null;
}

/** What the gauge says fell on a wet day. */
interface Observed {
  precip: number;
  /** Share of the water that fell as snow, 0–1; null when it can't be told. */
  share: number | null;
  ratio: number | null;
}

/** One hour of the model, what the physics needs. */
interface HourIn {
  precip: number;
  tempC: number | null;
  rh: number | null;
  modelShare: number | null;
  col: number | null;
  aloft: number | null;
  wind: number | null;
}

interface Day {
  obs: Observed;
  hours: HourIn[];
  /** 0–1, from how much water there was. */
  w: number;
}

/** A gauge's wet day, read: rain, snow, or too unclear to use. */
export function observe(c: DailyChange): Observed | null {
  // New snow at its deepest in the day where hourly depth has it: by midnight it has settled.
  const rise = c.peakDepthIn ?? c.depthIn;
  if (rise === null || (c.precipIn === null && c.sweIn === null)) return null;
  const swe = Math.max(0, c.sweIn ?? 0);
  // The gauge misses wind-blown snow and the pillow misses what melts, so the larger is the water.
  const precip = Math.max(c.precipIn ?? 0, swe);
  if (precip < WET_IN) return null;
  if (rise >= NEW_SNOW_DEPTH_IN) {
    const share = c.sweIn === null ? null : clamp(swe / precip, 0, 1);
    const ratio = share !== null && share >= RATIO_MIN_SHARE && swe >= RATIO_WATER_IN ? clamp(rise / swe, MIN_RATIO, MAX_RATIO) : null;
    return { precip, share, ratio };
  }
  if (rise < NO_SNOW_DEPTH_IN && precip >= RAIN_IN && (c.groundIn ?? 0) >= GROUND_IN) return { precip, share: 0, ratio: null };
  return null;
}

/** The model's hours in a station-local day, (start, start + 24 h], or null if too many are missing. */
function hoursOf(run: DeterministicRun, start: number): HourIn[] | null {
  const out: HourIn[] = [];
  run.times.forEach((t, i) => {
    if (t <= start || t > start + DAY) return;
    const mm = run.precipMm[i];
    if (mm === null) return;
    const snowCm = run.snowfallCm[i];
    const { col, aloft } = columnAt(run, i);
    out.push({
      precip: mm / MM_PER_IN,
      tempC: run.tempC[i],
      rh: run.rh[i],
      modelShare: snowCm !== null && mm > 0 ? Math.min(1, snowCm / SNOW_CM_PER_MM / mm) : null,
      col,
      aloft,
      wind: run.windMs[i],
    });
  });
  return out.length >= MIN_HOURS ? out : null;
}

/** What the physics makes of a day's hours, with the rain/snow line moved by `shiftC`. */
function predict(hours: HourIn[], shiftC: number) {
  let precip = 0;
  let swe = 0;
  let snow = 0;
  for (const h of hours) {
    if (h.precip <= 0) continue;
    const share = snowShare({ tempC: h.tempC, rh: h.rh, warmestAloftC: h.aloft, modelShare: h.modelShare, shiftC });
    const colMax = h.col !== null ? Math.max(h.col, h.tempC ?? -Infinity) : h.tempC;
    const ratio = colMax !== null ? snowRatio(colMax, h.wind) : 10;
    precip += h.precip;
    swe += h.precip * share;
    snow += h.precip * share * ratio;
  }
  return { precip, swe, snow, share: precip > 0 ? swe / precip : null, ratio: swe > 0 ? snow / swe : null };
}

/** The wet days at every gauge within the window, each with the model's hours. */
function wetDays(gauges: TypeGaugeInput[], now: number): Day[] {
  const days: Day[] = [];
  for (const g of gauges) {
    if (!g.hindcast) continue;
    for (const [date, change] of g.changes) {
      const start = stationTime(date, g.station.utcOffset);
      if (start + DAY > now || start < now - (VERIFY_DAYS + 1) * DAY) continue;
      const obs = observe(change);
      if (!obs) continue;
      const hours = hoursOf(g.hindcast, start);
      if (!hours) continue;
      days.push({ obs, hours, w: Math.min(1, obs.precip / FULL_WEIGHT_IN) });
    }
  }
  return days;
}

/** The rain/snow line shift that best matches the gauges' snow shares, by a search over tenths of a degree. */
function fitShift(days: Day[]): number {
  const scored = days.filter((d) => d.obs.share !== null);
  let best = 0;
  let bestLoss = Infinity;
  for (let tenth = -MAX_PHASE_SHIFT_C * 10; tenth <= MAX_PHASE_SHIFT_C * 10; tenth++) {
    const shift = tenth / 10;
    // The prior on the same scale as the evidence: a shift costs what it would move a day's snow share.
    let loss = PHASE_PRIOR * (shift / (RAIN_WET_BULB - SNOW_WET_BULB)) ** 2;
    for (const d of scored) {
      const p = predict(d.hours, shift).share;
      // A day the model kept dry says nothing about the rain/snow line.
      if (p === null) continue;
      loss += d.w * (p - d.obs.share!) ** 2;
    }
    // Ties go to the smaller shift.
    if (loss < bestLoss - 1e-9 || (Math.abs(loss - bestLoss) <= 1e-9 && Math.abs(shift) < Math.abs(best))) {
      best = shift;
      bestLoss = loss;
    }
  }
  return best;
}

/** Snow, rain or a mix, by the share of the water that fell as snow — the same cut the blend's snow type makes. */
export function phaseOf(share: number): "snow" | "mix" | "rain" {
  if (share >= 1 - MIX_SHARE) return "snow";
  return share <= MIX_SHARE ? "rain" : "mix";
}

/**
 * What the gauges near a spot say about its rain/snow line, from their daily
 * changes and the model's past hours at each. Null when there was nothing
 * wet to learn from or the model's hours are missing everywhere.
 */
export function learnType(gauges: TypeGaugeInput[], now: number, model = "ecmwf"): TypeVerification | null {
  const days = wetDays(gauges, now);
  const phaseDays = days.filter((d) => d.obs.share !== null && predict(d.hours, 0).share !== null);
  if (phaseDays.length === 0) return null;
  const shift = fitShift(phaseDays);

  // How often rain, snow or a mix came out the same, with and without the shift.
  let matchedBefore = 0;
  let matchedAfter = 0;
  for (const d of phaseDays) {
    const seen = phaseOf(d.obs.share!);
    if (phaseOf(predict(d.hours, 0).share!) === seen) matchedBefore++;
    if (phaseOf(predict(d.hours, shift).share!) === seen) matchedAfter++;
  }

  // The snow ratio, measured against the physics, on snowy days the model also made snow of: shown, not applied.
  let measuredSnow = 0;
  let measuredWater = 0;
  let modelSnow = 0;
  let modelWater = 0;
  let snowDays = 0;
  for (const d of days) {
    if (d.obs.ratio === null) continue;
    const p = predict(d.hours, shift);
    if (p.ratio === null || p.share === null || p.share < 0.5) continue;
    snowDays++;
    const water = d.obs.precip * (d.obs.share ?? 1);
    measuredSnow += water * d.obs.ratio;
    measuredWater += water;
    modelSnow += p.snow;
    modelWater += p.swe;
  }

  return {
    wetDays: phaseDays.length,
    rainDays: phaseDays.filter((d) => d.obs.share === 0).length,
    snowDays,
    phaseShiftC: round(shift, 1),
    measuredRatio: measuredWater > 0 ? round(measuredSnow / measuredWater, 1) : null,
    modelRatio: modelWater > 0 ? round(modelSnow / modelWater, 1) : null,
    matchedBefore,
    matchedAfter,
    model,
  };
}
