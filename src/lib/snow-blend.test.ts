import { describe, expect, it } from "vitest";
import { jsonFixture } from "./__fixtures__/load";
import { BLEND_MODELS, modelUrl, parseDeterministic, parseEnsemble, weightAt, type BlendModel } from "./openmeteo";
import { buildBlend, buildBuckets, localParts, snowKind, spreadSteps } from "./snow-blend";
import type { BlendVerification, VerifiedModel } from "./types";

const model = (key: string): BlendModel => BLEND_MODELS.find((m) => m.key === key)!;
const TZ = "America/Denver";
/** Midnight, Oct 13 2026, in Denver (MDT, UTC−6) — where Open-Meteo starts its hours. */
const START = Date.parse("2026-10-13T06:00:00Z");
const HOURS = 16 * 24;
const at = (localIso: string) => Date.parse(`${localIso}-06:00`);
/** 3 PM local on the first day. */
const NOW = at("2026-10-13T15:00:00");

interface Hour {
  t2?: number | null;
  rh?: number | null;
  p?: number | null;
  sf?: number | null;
  wind?: number | null;
  sp?: number | null;
  levels?: Record<number, number> | null;
}

/** Cold and calm at 2,655 m, with a 12-hour storm from midnight to noon on Oct 14 (2 mm/h). */
const alta = (time: number): Hour => {
  const storm = time >= at("2026-10-14T00:00:00") && time < at("2026-10-14T12:00:00");
  return {
    t2: -8, rh: 95, p: storm ? 2 : 0, sf: storm ? 1.4 : 0, wind: 3, sp: 740,
    // 1000 and 850 hPa are underground at 740 hPa, and warm: they must be ignored.
    levels: { 1000: 6, 925: 4, 850: 2, 700: -10, 600: -15, 500: -25 },
  };
};

/** An Open-Meteo forecast response, `timeformat=unixtime`. */
function omResponse(hour: (time: number, i: number) => Hour, opts: { hours?: number; every?: number } = {}) {
  const n = opts.hours ?? HOURS;
  const every = opts.every ?? 1;
  const times = Array.from({ length: n }, (_, i) => START / 1000 + i * 3600);
  const rows = times.map((t, i) => (i % every === 0 ? hour(t * 1000, i) : ({} as Hour)));
  const col = (f: (h: Hour) => number | null | undefined) => rows.map((h) => f(h) ?? null);
  const hourly: Record<string, unknown> = {
    time: times,
    temperature_2m: col((h) => h.t2),
    relative_humidity_2m: col((h) => h.rh),
    precipitation: col((h) => h.p),
    snowfall: col((h) => h.sf),
    wind_speed_10m: col((h) => h.wind),
    surface_pressure: col((h) => h.sp),
  };
  for (const hPa of [1000, 925, 850, 700, 600, 500]) hourly[`temperature_${hPa}hPa`] = col((h) => h.levels?.[hPa]);
  return { latitude: 40.59, longitude: -111.64, elevation: 2655, timezone: TZ, utc_offset_seconds: -21600, hourly };
}

/** An ensemble response: the control run and members, each scaling the storm. */
function ensembleResponse(scales: number[]) {
  const base = omResponse(alta).hourly as Record<string, (number | null)[]>;
  const hourly: Record<string, unknown> = { time: base.time };
  scales.forEach((scale, m) => {
    const suffix = m === 0 ? "" : `_member${String(m).padStart(2, "0")}`;
    hourly[`temperature_2m${suffix}`] = base.temperature_2m;
    hourly[`relative_humidity_2m${suffix}`] = base.relative_humidity_2m;
    hourly[`precipitation${suffix}`] = base.precipitation.map((p) => (p === null ? null : p * scale));
    hourly[`snowfall${suffix}`] = base.snowfall.map((s) => (s === null ? null : s * scale));
    hourly[`wind_speed_10m${suffix}`] = base.wind_speed_10m;
  });
  return { elevation: 2655, timezone: TZ, hourly };
}

describe("weightAt", () => {
  it("follows a model's curve and holds past its ends", () => {
    const hrrr = model("hrrr").weight;
    expect(weightAt(hrrr, 0)).toBe(3);
    expect(weightAt(hrrr, 33)).toBeCloseTo(1.5);
    expect(weightAt(hrrr, 100)).toBe(0);
    expect(weightAt(model("gefs").weight, 168)).toBeCloseTo(1);
    expect(weightAt(model("gfs").weight, 300)).toBe(1);
  });
});

describe("modelUrl", () => {
  it("asks for one model, in Unix time and m/s, with the column for deterministic models", () => {
    const url = new URL(modelUrl(model("ecmwf"), 40.58841, -111.63862));
    expect(url.host).toBe("api.open-meteo.com");
    expect(url.searchParams.get("models")).toBe("ecmwf_ifs");
    expect(url.searchParams.get("latitude")).toBe("40.588");
    expect(url.searchParams.get("timeformat")).toBe("unixtime");
    expect(url.searchParams.get("wind_speed_unit")).toBe("ms");
    expect(url.searchParams.get("hourly")).toContain("temperature_700hPa");
    const ens = new URL(modelUrl(model("gefs"), 40.588, -111.638));
    expect(ens.host).toBe("ensemble-api.open-meteo.com");
    expect(ens.searchParams.get("hourly")).not.toContain("hPa");
  });

  it("asks a short-range model only for the days it has", () => {
    const days = (key: string) => new URL(modelUrl(model(key), 40.588, -111.638)).searchParams.get("forecast_days");
    expect(days("hrrr")).toBe("3");
    expect(days("icon")).toBe("9");
    expect(days("ecmwf")).toBe("16");
    expect(days("gefs")).toBe("16");
  });
});

describe("parsing", () => {
  it("reads a recorded Open-Meteo response", () => {
    const run = parseDeterministic(model("ecmwf"), jsonFixture("open-meteo-ecmwf.json"));
    expect(run.timezone).toBe("America/Denver");
    expect(run.elevation).toBe(2655);
    expect(run.times[1] - run.times[0]).toBe(3600_000);
    expect(run.levels.find((l) => l.hPa === 700)!.tempC[0]).toBe(-9.4);
    expect(run.snowfallCm.length).toBe(run.times.length);
  });

  it("fills a variable the model doesn't have with nulls", () => {
    const json = omResponse(alta, { hours: 3 });
    delete (json.hourly as Record<string, unknown>).temperature_500hPa;
    const run = parseDeterministic(model("nbm"), json);
    expect(run.levels.find((l) => l.hPa === 500)!.tempC).toEqual([null, null, null]);
  });

  it("refuses an error answer or one without times", () => {
    expect(() => parseDeterministic(model("gfs"), { error: true, reason: "Cannot initialize" })).toThrow(/Cannot initialize/);
    expect(() => parseDeterministic(model("gfs"), { hourly: {} })).toThrow();
  });

  it("takes the control run and every member, skipping members without precipitation", () => {
    const json = ensembleResponse([1, 0.5, 2]);
    (json.hourly as Record<string, unknown>).precipitation_member03 = [null, null];
    const run = parseEnsemble(model("gefs"), json);
    expect(run.members).toHaveLength(3);
  });
});

describe("buildBuckets", () => {
  const times = Array.from({ length: HOURS }, (_, i) => START + i * 3600_000);

  it("starts at the current hour and splits at 6 AM and 6 PM local", () => {
    const buckets = buildBuckets(times, TZ, NOW + 20 * 60_000);
    expect(buckets[0]).toMatchObject({ date: "2026-10-13", half: "day" });
    expect(buckets[0].hours).toHaveLength(3);
    expect(buckets[1]).toMatchObject({ date: "2026-10-13", half: "night" });
    expect(buckets[1].hours).toHaveLength(12);
    expect(buckets[2]).toMatchObject({ date: "2026-10-14", half: "day" });
  });

  it("puts the small hours with the night before", () => {
    const buckets = buildBuckets(times, TZ, at("2026-10-14T02:00:00"));
    expect(buckets[0]).toMatchObject({ date: "2026-10-13", half: "night" });
    expect(buckets[0].hours).toHaveLength(4);
  });

  it("keeps local time across the end of daylight saving, and drops a partial last night", () => {
    // Three weeks, to reach Nov 1, when Denver falls back at 2 AM.
    const long = Array.from({ length: 21 * 24 }, (_, i) => START + i * 3600_000);
    const buckets = buildBuckets(long, TZ, NOW);
    const fallBack = buckets.find((b) => b.date === "2026-10-31" && b.half === "night")!;
    expect(fallBack.hours).toHaveLength(13);
    expect(localParts(long[buckets.at(-1)!.hours.at(-1)!], TZ).hour).toBe(17);
  });
});

describe("buildBlend", () => {
  const ecmwf = parseDeterministic(model("ecmwf"), omResponse(alta));

  it("turns the storm into snow with a cold-column ratio", () => {
    const blend = buildBlend([ecmwf], NOW);
    const [today, wednesday, thursday] = blend.days;
    // 24 mm of water, half each side of 6 AM, at 18:1 (warmest air above the ground is −8 °C).
    expect(today.date).toBe("2026-10-13");
    expect(today.snowIn).toBeCloseTo(8.5, 1);
    expect(today.nightIn).toBeCloseTo(8.5, 1);
    expect(today.dayIn).toBe(0);
    expect(wednesday.snowIn).toBeCloseTo(8.5, 1);
    expect(wednesday.precipIn).toBeCloseTo(0.47, 2);
    expect(wednesday.ratio).toBe(18);
    expect(thursday.snowIn).toBe(0);
    expect(today.high).toBe(18);
    expect(blend.days).toHaveLength(15);
    expect(blend.periods.map((p) => [p.label, p.snowIn])).toEqual([
      ["Next 5 days", 17],
      ["Days 6–10", 0],
      ["Days 11–15", 0],
    ]);
    expect(blend.elevationM).toBe(2655);
  });

  it("rains in a valley with a warm layer aloft, whatever the model's own split says", () => {
    const valley = parseDeterministic(
      model("ecmwf"),
      omResponse((t) => ({ ...alta(t), t2: 0.5, rh: 95, sp: 1010, levels: { 1000: 1, 925: 2, 850: 4, 700: -6, 600: -12, 500: -24 } })),
    );
    const [, wednesday] = buildBlend([valley], NOW).days;
    expect(wednesday.snowIn).toBe(0);
    expect(wednesday.precipIn).toBeCloseTo(0.47, 2);
  });

  it("weights high-resolution models up close", () => {
    // HRRR (weight 3 at under 18 h) has twice the storm; GFS (weight 1) the base.
    const soon = (t: number) => {
      const storm = t >= at("2026-10-13T18:00:00") && t < at("2026-10-14T00:00:00");
      return { ...alta(t), p: storm ? 2 : 0 };
    };
    const hrrr = parseDeterministic(model("hrrr"), omResponse((t) => ({ ...soon(t), p: soon(t).p * 2 }), { hours: 48 }));
    const gfs = parseDeterministic(model("gfs"), omResponse(soon));
    const [today] = buildBlend([hrrr, gfs], NOW).days;
    const gfsAlone = today.models.find((m) => m.key === "gfs")!.snowIn;
    const hrrrAlone = today.models.find((m) => m.key === "hrrr")!.snowIn;
    expect(hrrrAlone).toBeCloseTo(gfsAlone * 2, 0);
    expect(today.snowIn!).toBeCloseTo((3 * hrrrAlone + gfsAlone) / 4, 0);
    expect(today.lowIn).toBe(gfsAlone);
    expect(today.highIn).toBe(hrrrAlone);
  });

  it("runs as far as its longest model when a short-range one comes first", () => {
    const hrrr = parseDeterministic(model("hrrr"), omResponse(alta, { hours: 48 }));
    const gfs = parseDeterministic(model("gfs"), omResponse(alta));
    expect(buildBlend([hrrr, gfs], NOW).days.length).toBe(buildBlend([gfs], NOW).days.length);
  });

  it("lends the consensus column to a model without levels", () => {
    const nbm = parseDeterministic(model("nbm"), omResponse((t) => ({ ...alta(t), levels: null })));
    const blend = buildBlend([ecmwf, nbm], NOW);
    const wednesday = blend.days[1];
    expect(wednesday.models.find((m) => m.key === "nbm")!.snowIn).toBeCloseTo(8.5, 1);
  });

  it("counts a six-hourly model as covering the days between its steps", () => {
    const aifs = parseDeterministic(model("aifs"), omResponse((t) => ({ ...alta(t), p: alta(t).p! * 3 }), { every: 6 }));
    const wednesday = buildBlend([ecmwf, aifs], NOW).days[1];
    expect(wednesday.models.find((m) => m.key === "aifs")).toBeDefined();
  });

  it("uses an ensemble for the range early and for the blend late", () => {
    const gefs = parseEnsemble(model("gefs"), ensembleResponse([1, 0.5, 1.5, 2, 0]));
    const blend = buildBlend([ecmwf, gefs], NOW);
    const wednesday = blend.days[1];
    // Before day 5 the ensemble has no weight: the blend is ECMWF's.
    expect(wednesday.snowIn).toBeCloseTo(8.5, 1);
    const g = wednesday.models.find((m) => m.key === "gefs")!;
    expect(g.members).toBe(5);
    expect(g.snowIn).toBeCloseTo(8.5, 1);
    expect(g.p10In!).toBeLessThan(g.p90In!);
    expect(wednesday.lowIn).toBe(g.p10In);
    expect(wednesday.highIn).toBe(g.p90In);
  });

  it("lists models that failed, and needs at least one that answered", () => {
    expect(buildBlend([ecmwf], NOW, ["hrrr"]).failed).toEqual(["hrrr"]);
    expect(() => buildBlend([], NOW)).toThrow();
  });
});

describe("buildBlend, learning from verification and height", () => {
  const ecmwf = parseDeterministic(model("ecmwf"), omResponse(alta));
  /** A verification done at the runs' own height (2,655 m). */
  const verification = (models: Partial<VerifiedModel>[], gradient = 0.08): BlendVerification => ({
    targetFt: Math.round(2655 * 3.2808),
    days: 30,
    stations: [],
    gradient,
    models: models.map((m) => ({ key: "", wetDays: 10, forecastIn: 5, measuredIn: 5, errorIn: 0.1, logCorrection: 0, weights: [], ...m })),
  });

  it("corrects each model's precipitation by its record", () => {
    const v = verification([{ key: "ecmwf", logCorrection: Math.log(1.5) }]);
    const [, wednesday] = buildBlend([ecmwf], NOW, [], { verification: v }).days;
    expect(wednesday.snowIn).toBeCloseTo(8.5 * 1.5, 0);
    expect(wednesday.precipIn).toBeCloseTo(0.71, 2);
    expect(buildBlend([ecmwf], NOW, [], { verification: v }).verification).toBe(v);
  });

  it("weights a model by its record against the others", () => {
    const soon = (t: number) => {
      const storm = t >= at("2026-10-13T18:00:00") && t < at("2026-10-14T00:00:00");
      return { ...alta(t), p: storm ? 2 : 0 };
    };
    const hrrr = parseDeterministic(model("hrrr"), omResponse((t) => ({ ...soon(t), p: soon(t).p * 2 }), { hours: 48 }));
    const gfs = parseDeterministic(model("gfs"), omResponse(soon));
    // HRRR has been missing by more than the others lately: half its usual weight of 3.
    const v = verification([{ key: "hrrr", weights: [[36, 0.5]] }]);
    const [today] = buildBlend([hrrr, gfs], NOW, [], { verification: v }).days;
    const g = today.models.find((m) => m.key === "gfs")!.snowIn;
    const h = today.models.find((m) => m.key === "hrrr")!.snowIn;
    expect(today.snowIn!).toBeCloseTo((1.5 * h + g) / 2.5, 0);
  });

  it("works a resort out at its base and summit, where the snow line and the totals differ", () => {
    // Just below freezing at mid-mountain: snow there, rain 3,000 ft down.
    const marginal = parseDeterministic(model("ecmwf"), omResponse((t) => ({ ...alta(t), t2: -1, levels: { 700: -3, 600: -12, 500: -24 } })));
    const blend = buildBlend([marginal], NOW, [], {
      bands: [
        { label: "Base", elevationFt: 2655 * 3.2808 - 3000 },
        { label: "Summit", elevationFt: 2655 * 3.2808 + 2000 },
      ],
    });
    const [base, summit] = blend.bands;
    expect(base.days).toHaveLength(blend.days.length);
    expect(base.periods).toHaveLength(blend.periods.length);
    // 12 mm of water at about 10:1, wet snow near freezing.
    const mid = blend.days[1].snowIn!;
    expect(mid).toBeGreaterThan(4);
    expect(base.days[1].snowIn).toBe(0);
    // Colder (a fluffier ratio) and wetter (the prior gradient) at the top.
    expect(summit.days[1].snowIn!).toBeGreaterThan(mid * Math.exp(2 * 0.08));
    // Wet snow mid-mountain, drier at the summit; each height has its own hours.
    expect(blend.days[1].dayKind).toBe("heavy");
    expect(summit.days[1].dayKind).toBe("powder");
    expect(summit.days[1].hours.length).toBe(blend.days[1].hours.length);
    expect(summit.periods[0].label).toBe("Next 5 days");
    expect(summit.elevationFt).toBe(Math.round(2655 * 3.2808 + 2000));
  });

  it("uses the learned gradient for the bands", () => {
    const bands = [{ label: "Summit", elevationFt: 2655 * 3.2808 + 2000 }];
    const flat = buildBlend([ecmwf], NOW, [], { verification: verification([], 0), bands });
    const steep = buildBlend([ecmwf], NOW, [], { verification: verification([], 0.3), bands });
    // Same temperatures at the summit either way; only the precipitation differs, by e^(0.3 × 2).
    expect(steep.bands[0].days[1].snowIn! / flat.bands[0].days[1].snowIn!).toBeCloseTo(Math.exp(0.6), 1);
    expect(steep.days[1].snowIn).toBe(flat.days[1].snowIn);
  });

  it("moves the rain/snow line by what the gauges taught it", () => {
    const learned = (phaseShiftC: number) => ({
      ...verification([]),
      type: { wetDays: 8, rainDays: 0, snowDays: 6, phaseShiftC, measuredRatio: 9, modelRatio: 18, matchedBefore: 2, matchedAfter: 6, model: "ecmwf" },
    });
    // 1.5 °C and humid is mostly rain by default; with the line 1 °C warmer, all snow.
    const marginal = parseDeterministic(model("ecmwf"), omResponse((t) => ({ ...alta(t), t2: 1.5, levels: { 700: -4, 600: -12, 500: -24 } })));
    const plain = buildBlend([marginal], NOW).days[1];
    const shifted = buildBlend([marginal], NOW, [], { verification: learned(1) }).days[1];
    expect(shifted.snowIn!).toBeGreaterThan(plain.snowIn! * 1.4);
    expect(plain.dayKind).toBe("mix");
    expect(shifted.dayKind).not.toBe("mix");
    // A cold storm is snow either way, at the ratio the physics gives.
    expect(buildBlend([ecmwf], NOW, [], { verification: learned(1) }).days[1].snowIn).toBeCloseTo(8.5, 1);
  });

  it("has no bands unless asked", () => {
    expect(buildBlend([ecmwf], NOW).bands).toEqual([]);
    expect(buildBlend([ecmwf], NOW).verification).toBeNull();
  });
});

describe("snow type", () => {
  it("calls dry snow powder, wet snow heavy, and rain or ice in it a mix", () => {
    expect(snowKind({ snow: 1.5, swe: 0.1, precip: 0.1, ice: 0 }, 0.1)).toBe("powder");
    expect(snowKind({ snow: 0.8, swe: 0.1, precip: 0.1, ice: 0 }, 0.1)).toBe("heavy");
    expect(snowKind({ snow: 0.8, swe: 0.07, precip: 0.1, ice: 0 }, 0.1)).toBe("mix");
    expect(snowKind({ snow: 1.5, swe: 0.1, precip: 0.115, ice: 0.012 }, 0.1)).toBe("mix");
    expect(snowKind({ snow: 0.05, swe: 0.005, precip: 0.3, ice: 0 }, 0.1)).toBeNull();
    expect(snowKind({ snow: null, swe: 0.1, precip: 0.1, ice: 0 }, 0.1)).toBeNull();
  });

  it("finds a mix where a warm layer aloft melts some of it", () => {
    // 2 °C at 700 hPa above 740 hPa ground: half the flakes melt into sleet at −3 °C.
    const sleet = parseDeterministic(model("ecmwf"), omResponse((t) => ({ ...alta(t), t2: -3, levels: { 700: 2, 600: -8, 500: -20 } })));
    const wednesday = buildBlend([sleet], NOW).days[1];
    expect(wednesday.dayKind).toBe("mix");
    expect(wednesday.hours.find((h) => h.hour === 9)!.kind).toBe("mix");
  });

  it("types each half-day and hour of a cold storm as powder", () => {
    const ecmwf = parseDeterministic(model("ecmwf"), omResponse(alta));
    const [today, wednesday] = buildBlend([ecmwf], NOW).days;
    expect(today.nightKind).toBe("powder");
    expect(today.dayKind).toBeNull();
    expect(wednesday.dayKind).toBe("powder");
    expect(wednesday.nightKind).toBeNull();
    expect(wednesday.hours.filter((h) => h.kind === "powder").map((h) => h.hour)).toEqual([6, 7, 8, 9, 10, 11]);
  });
});

describe("hours", () => {
  const ecmwf = parseDeterministic(model("ecmwf"), omResponse(alta));

  it("run from now, then 6 AM to 6 AM, and add up to the day", () => {
    const [today, wednesday] = buildBlend([ecmwf], NOW).days;
    expect(today.hours[0].hour).toBe(15);
    expect(today.hours).toHaveLength(15);
    expect(wednesday.hours).toHaveLength(24);
    expect(wednesday.hours[0].hour).toBe(6);
    const total = today.hours.reduce((a, h) => a + h.snowIn, 0);
    expect(total).toBeCloseTo(today.snowIn!, 0);
    // The storm: midnight to noon on the 14th, which is the first day's night.
    const snowy = today.hours.filter((h) => h.snowIn > 0).map((h) => h.hour);
    expect(snowy).toEqual([0, 1, 2, 3, 4, 5]);
    expect(today.hours.find((h) => h.hour === 2)!.kind).toBe("powder");
    expect(today.hours[0].tempF).toBe(18);
  });

  it("spread a six-hourly model's steps over the hours between", () => {
    expect(spreadSteps([1, null, null, 6, null, 3])).toEqual([1, 2, 2, 2, 1.5, 1.5]);
    expect(spreadSteps([null, 2, 2])).toEqual([null, 2, 2]);
    const aifs = parseDeterministic(model("aifs"), omResponse(alta, { every: 6 }));
    const [today] = buildBlend([aifs], NOW).days;
    const snowy = today.hours.filter((h) => h.snowIn > 0);
    // Not one spike every six hours: every storm hour gets some.
    expect(snowy.length).toBeGreaterThanOrEqual(6);
  });
});
