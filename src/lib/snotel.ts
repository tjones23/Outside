import { distanceMiles } from "./geo";

/**
 * Measured snow from USDA NRCS SNOTEL: about 900 automated stations in the
 * western mountains, each with a snow depth sensor and a snow pillow that
 * weighs the snowpack's water. Many sit on or beside ski areas (Atwater is
 * at Alta), which makes the nearest one the best free, public stand-in for a
 * resort's own reported base — resorts publish theirs only through paid
 * feeds.
 *
 * Read through NRCS's AWDB REST API, which is free and keyless.
 */

const AWDB = "https://wcc.sc.egov.usda.gov/awdbRestApi/services/v1";

/** A station counts as "near" within this many miles. */
export const SNOTEL_RADIUS_MILES = 20;
/**
 * Each 1,000 ft of height difference counts as this many miles of distance
 * when picking one. In the mountains height matters far more than distance:
 * two spots a mile apart and 2,000 ft apart can see feet of difference from
 * one storm, while two at the same height ten miles apart often match.
 */
export const MILES_PER_1000_FT = 5;
/** Verification looks for gauges this far out: wider, for more of them at more heights. */
export const VERIFY_RADIUS_MILES = 30;
/** At most this many gauges check the models for a spot. */
export const VERIFY_STATIONS = 4;

export interface SnotelStation {
  /** AWDB's triplet, "1308:UT:SNTL". */
  id: string;
  name: string;
  lat: number;
  lon: number;
  elevationFt: number;
  /** Hours from UTC of the station's clock (standard time, all year). */
  utcOffset: number;
}

/** A station's latest depth, for lists. */
export interface SnotelDepth extends SnotelStation {
  depthIn: number;
  /** Unix ms of the newest reading used. */
  at: number;
  /** New snow over the 24 hours to `at` (see `newSnow`); null without a reading a day back. */
  newIn24: number | null;
}

export interface SnotelDay {
  /**
   * The station-local date. AWDB's daily value for a date is the reading at
   * the midnight that ends it, so `newIn` is what fell during that day.
   */
  date: string;
  depthIn: number | null;
  sweIn: number | null;
  /** Depth gained over the day, when it was new snow (see `newSnow`). */
  newIn: number | null;
  /** Today, from the latest hourly readings. */
  partial?: boolean;
}

/** The `/api/snow-past` station block. */
export interface SnotelReport {
  station: SnotelStation;
  miles: number;
  /** Now, from the newest hourly readings. */
  depthIn: number | null;
  sweIn: number | null;
  at: number | null;
  /** Oldest first: 15 whole days, then today's so far. */
  days: SnotelDay[];
  /** "Last 5 days", "6–10 days ago", "11–15 days ago". */
  periods: { label: string; newIn: number | null; sweGainIn: number | null }[];
}

export function stationsUrl(): string {
  return `${AWDB}/stations?${new URLSearchParams({
    stationTriplets: "*:*:SNTL",
    returnForecastPointMetadata: "false",
    returnReservoirMetadata: "false",
    returnStationElements: "false",
    activeOnly: "true",
  })}`;
}

/** AWDB dates are station-local; this is wide enough to cover every US zone. */
function awdbTime(ms: number): string {
  return new Date(ms).toISOString().slice(0, 16).replace("T", " ");
}

/**
 * Hourly depth and snow water at every station in a state over the last day
 * and a bit, for the latest depth and the new snow since a day before it.
 * AWDB is slow to answer a request for every station at once (half a
 * minute); one per state, side by side, takes several seconds.
 */
export function latestDepthsUrl(state: string, now: number): string {
  return `${AWDB}/data?${new URLSearchParams({
    stationTriplets: `*:${state}:SNTL`,
    elements: "SNWD,WTEQ",
    duration: "HOURLY",
    // Station clocks run 7–9 hours behind UTC, so this is the last 27–29 hours of readings.
    beginDate: awdbTime(now - 36 * 3600_000),
    endDate: awdbTime(now + 3600_000),
  })}`;
}

export function stationDataUrl(id: string, duration: "DAILY" | "HOURLY", now: number): string {
  const days = duration === "DAILY" ? 17 : 1;
  return `${AWDB}/data?${new URLSearchParams({
    stationTriplets: id,
    elements: "SNWD,WTEQ",
    duration,
    beginDate: duration === "DAILY" ? awdbTime(now - days * 86400_000).slice(0, 10) : awdbTime(now - 20 * 3600_000),
    endDate: duration === "DAILY" ? awdbTime(now + 86400_000).slice(0, 10) : awdbTime(now + 14 * 3600_000),
  })}`;
}

/** Several stations' midnight gauge and pillow readings over the verification window, in one request. */
export function verificationDataUrl(ids: readonly string[], now: number, days: number): string {
  return `${AWDB}/data?${new URLSearchParams({
    stationTriplets: ids.join(","),
    elements: "PREC,WTEQ,SNWD",
    duration: "DAILY",
    beginDate: awdbTime(now - (days + 2) * 86400_000).slice(0, 10),
    endDate: awdbTime(now + 86400_000).slice(0, 10),
  })}`;
}

/**
 * Several stations' hourly depth over the verification window, for new snow
 * measured at its deepest in the day rather than at midnight after it has
 * settled.
 */
export function verificationDepthUrl(ids: readonly string[], now: number, days: number): string {
  return `${AWDB}/data?${new URLSearchParams({
    stationTriplets: ids.join(","),
    elements: "SNWD",
    duration: "HOURLY",
    beginDate: awdbTime(now - (days + 2) * 86400_000),
    endDate: awdbTime(now + 3600_000),
  })}`;
}

/** A gauge rise bigger than this in a day is a reset or a fault, not weather. */
const MAX_DAILY_WATER_IN = 8;

/**
 * The water a station measured each day, inches: the larger of what its
 * precipitation gauge (PREC, which catches rain too) and its snow pillow
 * (WTEQ) gained since the midnight before. Both undercount — the gauge
 * misses wind-blown snow, the pillow misses whatever melts — so the larger
 * is the better measure. Null for a day neither covers, or when the gauge
 * reset (it starts over each October 1st) and the pillow has nothing.
 */
export function dailyWater(series: StationSeries | undefined): Map<string, number | null> {
  const prec = new Map(series?.get("PREC") ?? []);
  const swe = new Map(series?.get("WTEQ") ?? []);
  const dates = [...new Set([...prec.keys(), ...swe.keys()])].sort();
  const out = new Map<string, number | null>();
  const gain = (m: Map<string, number>, a: string, b: string) => {
    const x = m.get(a);
    const y = m.get(b);
    if (x === undefined || y === undefined) return null;
    const d = y - x;
    return d < -0.5 || d > MAX_DAILY_WATER_IN ? null : Math.max(0, d);
  };
  for (let i = 1; i < dates.length; i++) {
    // Only consecutive days: a gap would lump several days into one.
    if (Date.parse(`${dates[i]}T00:00:00Z`) - Date.parse(`${dates[i - 1]}T00:00:00Z`) !== 86400_000) continue;
    const g = gain(prec, dates[i - 1], dates[i]);
    const p = gain(swe, dates[i - 1], dates[i]);
    out.set(dates[i], g === null && p === null ? null : Math.max(g ?? 0, p ?? 0));
  }
  return out;
}

/** A depth change bigger than this in a day is a sensor fault. */
const MAX_DAILY_DEPTH_IN = 60;

/** What a station's gauge, pillow and depth sensor each gained over a station-local day; depth can fall. */
export interface DailyChange {
  precipIn: number | null;
  sweIn: number | null;
  /** Midnight to midnight. */
  depthIn: number | null;
  /** The day's deepest (a three-hour median, past sensor jitter) over the midnight before; null without hourly readings. */
  peakDepthIn?: number | null;
  /** Snow on the ground at the start of the day. */
  groundIn?: number | null;
}

const HOUR = 3600_000;

/** The deepest a day got over its start, from hourly depth, smoothed by a running median of three. */
function peakRise(hourly: [number, number][], start: number): number | null {
  const before = hourly.filter(([t]) => t > start - 3 * HOUR && t <= start).map(([, v]) => v);
  const during = hourly.filter(([t]) => t > start && t <= start + 24 * HOUR).map(([, v]) => v);
  if (before.length === 0 || during.length < 18) return null;
  const mid = (xs: number[]) => [...xs].sort((a, b) => a - b)[xs.length >> 1];
  let peak = -Infinity;
  for (let i = 1; i < during.length - 1; i++) peak = Math.max(peak, mid(during.slice(i - 1, i + 2)));
  const rise = peak - mid(before);
  return Math.abs(rise) > MAX_DAILY_DEPTH_IN ? null : rise;
}

/**
 * Each day's change in all three, for telling rain from snow: rain fills the
 * gauge without building depth, and new depth over new water is the snow
 * ratio. Faults and resets (see `dailyWater`) are null.
 */
export function dailyChanges(series: StationSeries | undefined, hourlyDepth?: [string, number][], utcOffset = 0): Map<string, DailyChange> {
  const hourly = (hourlyDepth ?? []).map(([at, v]): [number, number] => [stationTime(at, utcOffset), v]);
  const el = (code: string) => new Map(series?.get(code) ?? []);
  const prec = el("PREC");
  const swe = el("WTEQ");
  const depth = el("SNWD");
  const dates = [...new Set([...prec.keys(), ...swe.keys(), ...depth.keys()])].sort();
  const diff = (m: Map<string, number>, a: string, b: string) => {
    const x = m.get(a);
    const y = m.get(b);
    return x === undefined || y === undefined ? null : y - x;
  };
  const out = new Map<string, DailyChange>();
  for (let i = 1; i < dates.length; i++) {
    if (Date.parse(`${dates[i]}T00:00:00Z`) - Date.parse(`${dates[i - 1]}T00:00:00Z`) !== 86400_000) continue;
    const p = diff(prec, dates[i - 1], dates[i]);
    const w = diff(swe, dates[i - 1], dates[i]);
    const d = diff(depth, dates[i - 1], dates[i]);
    out.set(dates[i], {
      precipIn: p === null || p < -0.5 || p > MAX_DAILY_WATER_IN ? null : Math.max(0, p),
      sweIn: w === null || w > MAX_DAILY_WATER_IN || w < -MAX_DAILY_WATER_IN ? null : w,
      depthIn: d === null || Math.abs(d) > MAX_DAILY_DEPTH_IN ? null : d,
      peakDepthIn: hourly.length > 0 ? peakRise(hourly, stationTime(dates[i], utcOffset)) : null,
      groundIn: depth.get(dates[i - 1]) ?? null,
    });
  }
  return out;
}

const TRIPLET = /^\d{3,5}:[A-Z]{2}:SNTL$/;

export function isStationId(id: string): boolean {
  return TRIPLET.test(id);
}

export function parseStations(json: unknown): SnotelStation[] {
  if (!Array.isArray(json)) throw new Error("AWDB answered without a station list");
  return json.flatMap((s): SnotelStation[] => {
    const r = s as Record<string, unknown>;
    const id = r.stationTriplet;
    if (typeof id !== "string" || !isStationId(id)) return [];
    if (typeof r.latitude !== "number" || typeof r.longitude !== "number") return [];
    return [
      {
        id,
        name: typeof r.name === "string" ? r.name : id,
        lat: r.latitude,
        lon: r.longitude,
        elevationFt: typeof r.elevation === "number" ? Math.round(r.elevation) : 0,
        utcOffset: typeof r.dataTimeZone === "number" ? r.dataTimeZone : -8,
      },
    ];
  });
}

/** One station's readings, by element code, each as [station-local date string, value]. */
export type StationSeries = Map<string, [string, number][]>;

/** AWDB's data answer as station id → element → readings, nulls dropped. */
export function parseData(json: unknown): Map<string, StationSeries> {
  if (!Array.isArray(json)) throw new Error("AWDB answered without data");
  const out = new Map<string, StationSeries>();
  for (const s of json) {
    const r = s as { stationTriplet?: unknown; data?: unknown };
    if (typeof r.stationTriplet !== "string" || !Array.isArray(r.data)) continue;
    const series: StationSeries = new Map();
    for (const d of r.data as { stationElement?: { elementCode?: unknown }; values?: unknown }[]) {
      const code = d.stationElement?.elementCode;
      if (typeof code !== "string" || !Array.isArray(d.values)) continue;
      const values = (d.values as { date?: unknown; value?: unknown }[]).flatMap((v): [string, number][] =>
        typeof v.date === "string" && typeof v.value === "number" && Number.isFinite(v.value) ? [[v.date, v.value]] : [],
      );
      series.set(code, values);
    }
    out.set(r.stationTriplet, series);
  }
  return out;
}

/** "2026-10-14 15:00" at a station's offset → Unix ms. */
export function stationTime(local: string, utcOffset: number): number {
  return Date.parse(`${local.replace(" ", "T")}${local.length === 10 ? "T00:00" : ""}:00Z`) - utcOffset * 3600_000;
}

/**
 * Depth sensors read a fresh value every hour and jitter by an inch or two
 * as the snow settles and the sound bounces off new flakes. The median of the
 * last three readings is steadier than the last one alone.
 */
export function latestOf(readings: [string, number][], utcOffset: number): { value: number; at: number } | null {
  const last = readings.slice(-3).map(([, v]) => v);
  if (last.length === 0) return null;
  const sorted = [...last].sort((a, b) => a - b);
  // Depth can't be negative; a negative reading is a sensor that's reset over bare ground.
  return { value: Math.max(0, sorted[sorted.length >> 1]), at: stationTime(readings.at(-1)![0], utcOffset) };
}

/**
 * The latest of `readings` at or before `at`, as `latestOf` takes it, when
 * the newest of those is within two hours of `at` (a station that skipped
 * that stretch has no reading to compare).
 */
export function readingAt(readings: [string, number][], at: number, utcOffset: number): number | null {
  const upTo = readings.filter(([t]) => stationTime(t, utcOffset) <= at);
  const found = latestOf(upTo, utcOffset);
  return found && at - found.at <= 2 * 3600_000 ? found.value : null;
}

export function buildDepths(stations: SnotelStation[], data: Map<string, StationSeries>): SnotelDepth[] {
  return stations.flatMap((s) => {
    const series = data.get(s.id);
    const depth = series?.get("SNWD") ?? [];
    const swe = series?.get("WTEQ") ?? [];
    const latest = latestOf(depth, s.utcOffset);
    if (!latest) return [];
    const dayBefore = latest.at - 24 * 3600_000;
    const newIn = newSnow(
      readingAt(depth, dayBefore, s.utcOffset),
      latest.value,
      readingAt(swe, dayBefore, s.utcOffset),
      readingAt(swe, latest.at, s.utcOffset),
    );
    return [{ ...s, depthIn: latest.value, at: latest.at, newIn24: newIn === null ? null : round1(newIn) }];
  });
}

/**
 * Stations within `radius` miles of a spot, best first: each 1,000 ft of
 * height difference counts as `MILES_PER_1000_FT` miles when the spot's
 * height is known.
 */
function rankStations<T extends SnotelStation>(
  stations: T[],
  lat: number,
  lon: number,
  elevationFt: number | null,
  radius: number,
): { station: T; miles: number; score: number }[] {
  const out: { station: T; miles: number; score: number }[] = [];
  const dLat = radius / 69 + 0.05;
  const dLon = dLat / Math.max(0.2, Math.cos((lat * Math.PI) / 180));
  for (const station of stations) {
    if (Math.abs(station.lat - lat) > dLat || Math.abs(station.lon - lon) > dLon) continue;
    const miles = distanceMiles([lat, lon], [station.lat, station.lon]);
    if (miles > radius) continue;
    const climb = elevationFt === null ? 0 : (Math.abs(station.elevationFt - elevationFt) / 1000) * MILES_PER_1000_FT;
    out.push({ station, miles, score: miles + climb });
  }
  return out.sort((a, b) => a.score - b.score);
}

/**
 * The station to show for a spot: the nearest within `SNOTEL_RADIUS_MILES`,
 * with each 1,000 ft of height difference counting as five miles when the
 * spot's height is known — a station at the resort's mid-mountain beats a
 * closer one down in the valley.
 */
export function nearestStation<T extends SnotelStation>(
  stations: T[],
  lat: number,
  lon: number,
  elevationFt: number | null,
): { station: T; miles: number } | null {
  const best = rankStations(stations, lat, lon, elevationFt, SNOTEL_RADIUS_MILES)[0];
  return best ? { station: best.station, miles: best.miles } : null;
}

/**
 * The gauges that check the models for a spot: up to `VERIFY_STATIONS`
 * within `VERIFY_RADIUS_MILES`, ranked like `nearestStation`. Several at
 * different heights let verification see how much more falls higher up.
 */
export function verificationStations<T extends SnotelStation>(
  stations: T[],
  lat: number,
  lon: number,
  elevationFt: number | null,
): { station: T; miles: number }[] {
  return rankStations(stations, lat, lon, elevationFt, VERIFY_RADIUS_MILES)
    .slice(0, VERIFY_STATIONS)
    .map(({ station, miles }) => ({ station, miles }));
}

/**
 * New snow from one midnight's depth to the next. Settling, wind and sensor
 * jitter move the depth by an inch or so without any snow, so a rise counts
 * only when the snow pillow gained water too (≥ 0.1″) or the rise is big
 * enough (≥ 3″) not to be noise. It still undercounts: snow that falls and
 * settles in the same day shows only as its settled depth.
 */
export function newSnow(depthBefore: number | null, depthAfter: number | null, sweBefore: number | null, sweAfter: number | null): number | null {
  if (depthBefore === null || depthAfter === null) return null;
  const rise = depthAfter - depthBefore;
  if (rise <= 0) return 0;
  const sweGain = sweBefore !== null && sweAfter !== null ? sweAfter - sweBefore : null;
  return (sweGain !== null && sweGain >= 0.1) || rise >= 3 ? rise : 0;
}

const round1 = (n: number) => Math.round(n * 10) / 10;

/**
 * A station's report: today's depth, the last 15 days' closing readings
 * with the new snow each day, and new snow over the same three stretches
 * as the model hindcast.
 */
export function buildReport(
  station: SnotelStation,
  miles: number,
  daily: StationSeries | undefined,
  hourly: StationSeries | undefined,
): SnotelReport {
  const depth = new Map(daily?.get("SNWD") ?? []);
  const swe = new Map(daily?.get("WTEQ") ?? []);
  const dates = [...new Set([...depth.keys(), ...swe.keys()])].sort();
  const latestDepth = latestOf(hourly?.get("SNWD") ?? [], station.utcOffset);
  const latestSwe = latestOf(hourly?.get("WTEQ") ?? [], station.utcOffset);

  const days: SnotelDay[] = dates.map((date, i) => {
    const prev = dates[i - 1];
    return {
      date,
      depthIn: depth.get(date) ?? null,
      sweIn: swe.get(date) ?? null,
      newIn:
        prev === undefined
          ? null
          : newSnow(depth.get(prev) ?? null, depth.get(date) ?? null, swe.get(prev) ?? null, swe.get(date) ?? null),
    };
  });
  // Snow since the last midnight reading: today's row, still going.
  const lastDay = days.at(-1);
  const hourlyDepth = hourly?.get("SNWD") ?? [];
  const todayDate = hourlyDepth.at(-1)?.[0].slice(0, 10);
  const today: SnotelDay | null =
    lastDay && latestDepth && todayDate && todayDate > lastDay.date
      ? {
          date: todayDate,
          depthIn: latestDepth.value,
          sweIn: latestSwe?.value ?? null,
          newIn: newSnow(lastDay.depthIn, latestDepth.value, lastDay.sweIn, latestSwe?.value ?? null),
          partial: true,
        }
      : null;

  const recent = days.slice(-15);
  // Five whole days each, counted back from the last midnight; the latest also gets today's.
  const stretch = (from: number, to: number) => {
    const part = recent.slice(Math.max(0, recent.length - to), recent.length - from);
    if (part.length < to - from || part.some((d) => d.newIn === null)) return { newIn: null, sweGainIn: null };
    const last = from === 0 && today ? today : part.at(-1)!;
    const total = part.reduce((a, d) => a + d.newIn!, 0) + (last === today ? (today.newIn ?? 0) : 0);
    const before = days[days.length - to - 1]?.sweIn ?? null;
    return { newIn: round1(total), sweGainIn: before !== null && last.sweIn !== null ? round1(last.sweIn - before) : null };
  };

  return {
    station,
    miles: round1(miles),
    depthIn: latestDepth?.value ?? lastDay?.depthIn ?? null,
    sweIn: latestSwe?.value ?? lastDay?.sweIn ?? null,
    at: latestDepth?.at ?? null,
    days: today ? [...recent, today] : recent,
    periods: [
      { label: "Last 5 days", ...stretch(0, 5) },
      { label: "6–10 days ago", ...stretch(5, 10) },
      { label: "11–15 days ago", ...stretch(10, 15) },
    ],
  };
}
