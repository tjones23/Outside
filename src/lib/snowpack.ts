import { isStationId, type SnotelStation } from "./snotel";

/**
 * Snowpack, the way NRCS reports it: each SNOTEL station's snow water
 * equivalent (the water its snow pillow weighs) as a share of the 1991–2020
 * median for the same day of the year. Water, not depth, because depth
 * settles and drifts while the water is what the snowpack holds. AWDB hands
 * back the median alongside each daily value when asked for it.
 */

const AWDB = "https://wcc.sc.egov.usda.gov/awdbRestApi/services/v1";

/** A reading older than this is a station that's gone quiet; it's left off. */
export const SNOWPACK_MAX_AGE_DAYS = 4;
/**
 * Below this median (inches of water) the percentage says more about the
 * calendar than the snow — 0.3″ against a median of 0.1″ is "300%" — so the
 * station shows its water without a percentage.
 */
export const MIN_MEDIAN_IN = 0.5;

export interface SnowpackStation extends SnotelStation {
  /** Snow water equivalent, inches. */
  sweIn: number;
  /** The 1991–2020 median for this day, inches; null for a station too young to have one. */
  medianIn: number | null;
  /** `sweIn` as a whole percent of `medianIn`; null without a median worth dividing by. */
  pctMedian: number | null;
  /** The median season's peak water, inches, when AWDB knows it. */
  medianPeakIn: number | null;
  /** Station-local date of the reading, "2026-11-30". */
  date: string;
}

export interface SnowpackData {
  stations: SnowpackStation[];
  /** State codes ("CO") whose readings didn't load this time, so their stations are missing. */
  missing: string[];
}

/** The bands NRCS colors its snowpack maps by: share of median, lower bound inclusive. */
export type SnowpackBand = "na" | "lt50" | "50" | "70" | "90" | "110" | "130" | "150";

export const SNOWPACK_BANDS: { band: Exclude<SnowpackBand, "na">; min: number; label: string; color: string; text: string }[] = [
  { band: "lt50", min: -Infinity, label: "Under 50%", color: "#b91c1c", text: "#ffffff" },
  { band: "50", min: 50, label: "50–69%", color: "#ea580c", text: "#ffffff" },
  { band: "70", min: 70, label: "70–89%", color: "#facc15", text: "#18181b" },
  { band: "90", min: 90, label: "90–109%", color: "#22c55e", text: "#052e16" },
  { band: "110", min: 110, label: "110–129%", color: "#22d3ee", text: "#083344" },
  { band: "130", min: 130, label: "130–149%", color: "#3b82f6", text: "#ffffff" },
  { band: "150", min: 150, label: "150% or more", color: "#1e3a8a", text: "#ffffff" },
];
export const NO_MEDIAN = { label: "No median yet", color: "#d4d4d8", text: "#18181b" };

export function snowpackBand(pct: number | null): SnowpackBand {
  if (pct === null) return "na";
  let band: SnowpackBand = "lt50";
  for (const b of SNOWPACK_BANDS) if (pct >= b.min) band = b.band;
  return band;
}

export function bandStyle(band: SnowpackBand): { color: string; text: string; label: string } {
  return band === "na" ? NO_MEDIAN : SNOWPACK_BANDS.find((b) => b.band === band)!;
}

/** "2026-12-01" for a moment, in UTC: AWDB reads dates as station-local, so a day either side covers every zone. */
function day(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

/**
 * Stations per request. AWDB's time grows with the stations asked for: all
 * of Colorado's ~117 at once takes 12–16 s, close enough to the timeout to
 * fail now and then, while 30 take about 3 s.
 */
export const SNOWPACK_BATCH = 30;

/** Stations in batches of `SNOWPACK_BATCH`, each within one state so a failure can be named. */
export function snowpackBatches(stations: SnotelStation[]): { state: string; ids: string[] }[] {
  const byState = new Map<string, string[]>();
  for (const s of stations) {
    const state = s.id.split(":")[1];
    byState.set(state, [...(byState.get(state) ?? []), s.id]);
  }
  return [...byState].flatMap(([state, ids]) =>
    Array.from({ length: Math.ceil(ids.length / SNOWPACK_BATCH) }, (_, i) => ({
      state,
      ids: ids.slice(i * SNOWPACK_BATCH, (i + 1) * SNOWPACK_BATCH),
    })),
  );
}

/** The last few daily water readings, with medians, at the given stations. */
export function snowpackUrl(ids: readonly string[], now: number): string {
  return `${AWDB}/data?${new URLSearchParams({
    stationTriplets: ids.join(","),
    elements: "WTEQ",
    duration: "DAILY",
    beginDate: day(now - SNOWPACK_MAX_AGE_DAYS * 86400_000),
    endDate: day(now + 86400_000),
    centralTendencyType: "MEDIAN",
  })}`;
}

interface Reading {
  date: string;
  sweIn: number;
  medianIn: number | null;
  medianPeakIn: number | null;
}

const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

/** AWDB's answer as station id → its newest water reading (and that day's median). */
export function parseSnowpack(json: unknown): Map<string, Reading> {
  if (!Array.isArray(json)) throw new Error("AWDB answered without data");
  const out = new Map<string, Reading>();
  for (const s of json as { stationTriplet?: unknown; data?: unknown }[]) {
    if (typeof s.stationTriplet !== "string" || !isStationId(s.stationTriplet) || !Array.isArray(s.data)) continue;
    const element = (s.data as { stationElement?: { elementCode?: unknown }; values?: unknown; timingCentralTendencies?: unknown }[]).find(
      (d) => d.stationElement?.elementCode === "WTEQ",
    );
    if (!element || !Array.isArray(element.values)) continue;
    const latest = (element.values as { date?: unknown; value?: unknown; median?: unknown }[])
      .filter((v): v is { date: string; value: number; median?: unknown } => typeof v.date === "string" && num(v.value) !== null)
      .sort((a, b) => a.date.localeCompare(b.date))
      .at(-1);
    if (!latest) continue;
    const peak = (element.timingCentralTendencies as { medianPeak?: { value?: unknown } } | undefined)?.medianPeak?.value;
    out.set(s.stationTriplet, {
      date: latest.date.slice(0, 10),
      // A pillow reads a hair below zero over bare ground.
      sweIn: Math.max(0, latest.value),
      medianIn: num(latest.median),
      medianPeakIn: num(peak),
    });
  }
  return out;
}

const round1 = (n: number) => Math.round(n * 10) / 10;

/** Join readings to stations, leaving off the quiet ones. */
export function buildSnowpack(stations: SnotelStation[], readings: Map<string, Reading>, now: number): SnowpackStation[] {
  const oldest = day(now - SNOWPACK_MAX_AGE_DAYS * 86400_000);
  return stations.flatMap((s): SnowpackStation[] => {
    const r = readings.get(s.id);
    if (!r || r.date < oldest) return [];
    const median = r.medianIn === null ? null : Math.max(0, r.medianIn);
    return [
      {
        ...s,
        sweIn: round1(r.sweIn),
        medianIn: median === null ? null : round1(median),
        pctMedian: median !== null && median >= MIN_MEDIAN_IN ? Math.round((r.sweIn / median) * 100) : null,
        medianPeakIn: r.medianPeakIn === null ? null : round1(r.medianPeakIn),
        date: r.date,
      },
    ];
  });
}
