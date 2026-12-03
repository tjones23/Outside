import { describe, expect, it } from "vitest";
import type { DeterministicRun } from "./openmeteo";
import { dailyChanges, type DailyChange, type SnotelStation } from "./snotel";
import { snowShare } from "./snow-ratio";
import { learnType, observe, phaseOf, type TypeGaugeInput } from "./type-verify";

const HOUR = 3600_000;
const DAY = 24 * HOUR;
/** Station clocks: MST, all year. */
const OFFSET = -7;
const station: SnotelStation = { id: "1308:UT:SNTL", name: "Atwater", lat: 40.59, lon: -111.64, elevationFt: 8750, utcOffset: OFFSET };
/** Midnight station time, Dec 2 2026; the window is the 30 days before. */
const NOW = Date.parse("2026-12-02T07:00:00Z");
const dateOf = (daysAgo: number) => new Date(NOW - daysAgo * DAY).toISOString().slice(0, 10);

interface ModelDay {
  daysAgo: number;
  t2: number;
  /** mm an hour, all day. */
  p: number;
  levels: Record<number, number>;
}

/** A month of ECMWF hours at the gauge: dry, but for `wet` days. */
function hindcast(wet: ModelDay[]): DeterministicRun {
  const start = NOW - 31 * DAY;
  const times = Array.from({ length: 32 * 24 }, (_, i) => start + (i + 1) * HOUR);
  // A station-local day `daysAgo` runs (midnight that starts it, midnight that ends it]; its date is the one it starts on.
  const at = (t: number) => wet.find((d) => t > NOW - (d.daysAgo + 1) * DAY && t <= NOW - d.daysAgo * DAY);
  const rows = times.map((t) => at(t));
  const levels = [700, 600, 500].map((hPa) => ({ hPa, tempC: rows.map((r) => r?.levels[hPa] ?? -20) }));
  return {
    kind: "deterministic",
    key: "ecmwf",
    times,
    timezone: "UTC",
    elevation: 2667,
    tempC: rows.map((r) => r?.t2 ?? -5),
    rh: rows.map(() => 95),
    precipMm: rows.map((r) => r?.p ?? 0),
    snowfallCm: rows.map(() => null),
    windMs: rows.map(() => 2),
    surfaceHPa: rows.map(() => 740),
    gustMs: rows.map(() => null),
    levels,
  };
}

/** The gauge's changes over the days that end each `daysAgo` midnight. */
function changes(days: Record<number, DailyChange>): Map<string, DailyChange> {
  return new Map(Object.entries(days).map(([ago, c]) => [dateOf(Number(ago) + 1), c]));
}

const COLD = { 700: -10, 600: -15, 500: -25 };
/** A day's worth of 1 mm/h: 0.94″ of water. */
const WATER = (24 * 1) / 25.4;

describe("observe", () => {
  it("reads new depth as snow, and water without it as rain", () => {
    expect(observe({ precipIn: 0.5, sweIn: 0.5, depthIn: 6 })).toEqual({ precip: 0.5, share: 1, ratio: 12 });
    expect(observe({ precipIn: 0.8, sweIn: 0.4, depthIn: 3 })).toEqual({ precip: 0.8, share: 0.5, ratio: null });
    expect(observe({ precipIn: 0.6, sweIn: 0.1, depthIn: -2, groundIn: 20 })).toEqual({ precip: 0.6, share: 0, ratio: null });
    expect(phaseOf(1)).toBe("snow");
    expect(phaseOf(0.5)).toBe("mix");
    expect(phaseOf(0)).toBe("rain");
  });

  it("takes new snow at its deepest in the day, before it settles", () => {
    // 12″ by afternoon, 8″ by midnight: 12:1, not 8:1.
    expect(observe({ precipIn: 1, sweIn: 1, depthIn: 8, peakDepthIn: 12 })!.ratio).toBe(12);
  });

  it("doesn't call rain on bare ground, where snow can melt as it lands", () => {
    expect(observe({ precipIn: 0.6, sweIn: 0, depthIn: 0, groundIn: 0 })).toBeNull();
    expect(observe({ precipIn: 0.6, sweIn: 0, depthIn: 0 })).toBeNull();
  });

  it("leaves dry or unclear days alone", () => {
    expect(observe({ precipIn: 0.05, sweIn: 0, depthIn: 0 })).toBeNull();
    // A little water and no new depth: could be snow that settled.
    expect(observe({ precipIn: 0.15, sweIn: 0.1, depthIn: 0 })).toBeNull();
    expect(observe({ precipIn: 0.5, sweIn: 0.5, depthIn: null })).toBeNull();
  });
});

describe("dailyChanges", () => {
  it("takes each element's change from one midnight to the next, depth falling too", () => {
    const series = new Map([
      ["PREC", [["2026-11-01", 5], ["2026-11-02", 5.6]] as [string, number][]],
      ["WTEQ", [["2026-11-01", 3], ["2026-11-02", 3.5]] as [string, number][]],
      ["SNWD", [["2026-11-01", 30], ["2026-11-02", 28]] as [string, number][]],
    ]);
    const c = dailyChanges(series).get("2026-11-02")!;
    expect(c.precipIn).toBeCloseTo(0.6);
    expect(c.sweIn).toBeCloseTo(0.5);
    expect(c.depthIn).toBe(-2);
  });

  it("finds the day's deepest from hourly depth, past a one-hour spike, and the snow on the ground at its start", () => {
    const series = new Map([
      ["WTEQ", [["2026-11-01", 3], ["2026-11-02", 4]] as [string, number][]],
      ["SNWD", [["2026-11-01", 20], ["2026-11-02", 26]] as [string, number][]],
    ]);
    // Station-local hours of Nov 2: building to 32″ by 6 PM, settling to 26″ by midnight, one reading spiking to 50″.
    const hourly: [string, number][] = [["2026-11-01 23:00", 20], ["2026-11-02 00:00", 20]];
    for (let h = 1; h <= 23; h++) hourly.push([`2026-11-02 ${String(h).padStart(2, "0")}:00`, h === 3 ? 50 : h <= 18 ? 20 + (12 * h) / 18 : 32 - ((h - 18) * 6) / 6]);
    hourly.push(["2026-11-03 00:00", 26]);
    const c = dailyChanges(series, hourly, OFFSET).get("2026-11-02")!;
    expect(c.depthIn).toBe(6);
    // The smoothing sits a touch under a sharp peak, and ignores the spike entirely.
    expect(c.peakDepthIn!).toBeGreaterThan(11);
    expect(c.peakDepthIn!).toBeLessThanOrEqual(12);
    expect(c.groundIn).toBe(20);
  });
});

describe("learnType", () => {
  it("reports the measured snow ratio beside the physics without applying it", () => {
    const cold = [3, 6, 9, 12, 15, 18].map((daysAgo) => ({ daysAgo, t2: -8, p: 1, levels: COLD }));
    // Kuchera at −8 °C gives about 18:1; the gauge measured 10:1 every time.
    const gauge: TypeGaugeInput = {
      station,
      hindcast: hindcast(cold),
      changes: changes(Object.fromEntries(cold.map((d) => [d.daysAgo, { precipIn: WATER, sweIn: WATER, depthIn: WATER * 10, groundIn: 10 }]))),
    };
    const t = learnType([gauge], NOW)!;
    expect(t.snowDays).toBe(6);
    expect(t.measuredRatio).toBeCloseTo(10, 0);
    expect(t.modelRatio!).toBeGreaterThan(16);
    expect(t.phaseShiftC).toBe(0);
    expect(t.matchedBefore).toBe(6);
    expect(t.matchedAfter).toBe(6);
  });

  it("moves the rain/snow line warmer where snow keeps falling above freezing", () => {
    // 1.5 °C and humid: the default calls this mostly rain; the gauge got snow each time.
    const marginal = [2, 5, 8, 11, 14, 17, 20, 23].map((daysAgo) => ({ daysAgo, t2: 1.5, p: 1, levels: { 700: -4, 600: -12, 500: -24 } }));
    const gauge: TypeGaugeInput = {
      station,
      hindcast: hindcast(marginal),
      changes: changes(Object.fromEntries(marginal.map((d) => [d.daysAgo, { precipIn: WATER, sweIn: WATER, depthIn: WATER * 9 }]))),
    };
    const before = snowShare({ tempC: 1.5, rh: 95, warmestAloftC: -4, modelShare: null });
    const t = learnType([gauge], NOW)!;
    // Snow needs about +0.6 °C here; eight days of it get most of the way, the prior holding the rest.
    expect(t.phaseShiftC).toBeGreaterThanOrEqual(0.4);
    expect(t.phaseShiftC).toBeLessThanOrEqual(0.6);
    expect(snowShare({ tempC: 1.5, rh: 95, warmestAloftC: -4, modelShare: null, shiftC: t.phaseShiftC })).toBeGreaterThan(before);
    expect(t.rainDays).toBe(0);
  });

  it("moves it colder where it has rained at temperatures the default calls snow", () => {
    const wet = [2, 5, 8, 11, 14, 17, 20, 23].map((daysAgo) => ({ daysAgo, t2: 0.6, p: 1, levels: { 700: -4, 600: -12, 500: -24 } }));
    const gauge: TypeGaugeInput = {
      station,
      hindcast: hindcast(wet),
      changes: changes(Object.fromEntries(wet.map((d) => [d.daysAgo, { precipIn: WATER, sweIn: 0, depthIn: -1, groundIn: 20 }]))),
    };
    const t = learnType([gauge], NOW)!;
    expect(t.rainDays).toBe(8);
    expect(t.phaseShiftC).toBeLessThan(-0.3);
    expect(t.matchedAfter).toBeGreaterThan(t.matchedBefore);
  });

  it("learns nothing from a dry month or without the model's hours", () => {
    expect(learnType([{ station, hindcast: hindcast([]), changes: changes({}) }], NOW)).toBeNull();
    const snowy = changes({ 3: { precipIn: 1, sweIn: 1, depthIn: 12 } });
    expect(learnType([{ station, hindcast: null, changes: snowy }], NOW)).toBeNull();
  });
});
