import { describe, expect, it } from "vitest";
import type { SnotelStation } from "./snotel";
import { buildSnowpack, parseSnowpack, SNOWPACK_BATCH, snowpackBand, snowpackBatches, snowpackUrl } from "./snowpack";

const NOW = Date.parse("2026-12-01T18:00:00Z");
const station = (id: string): SnotelStation => ({ id, name: id, lat: 40, lon: -106, elevationFt: 10000, utcOffset: -7 });

/** Trimmed from a real AWDB answer for Colorado. */
const ANSWER = [
  {
    stationTriplet: "303:CO:SNTL",
    data: [
      {
        stationElement: { elementCode: "WTEQ" },
        timingCentralTendencies: { medianPeak: { month: 3, day: 16, value: 7.6 } },
        values: [
          { date: "2026-11-29", value: 0.3, median: 0.7 },
          { date: "2026-11-30", value: 0.3, median: 0.8 },
        ],
      },
    ],
  },
  {
    stationTriplet: "1030:CO:SNTL",
    data: [
      {
        stationElement: { elementCode: "WTEQ" },
        timingCentralTendencies: { medianPeak: { month: 5, day: 1, value: 25.2 } },
        values: [
          { date: "2026-11-30", value: 3.1, median: 5.8 },
          { date: "2026-11-29", value: 3.1, median: 5.7 },
        ],
      },
    ],
  },
  // Too young for a median.
  { stationTriplet: "1344:CO:SNTL", data: [{ stationElement: { elementCode: "WTEQ" }, values: [{ date: "2026-11-30", value: 6.6 }] }] },
  // Gone quiet a week ago.
  { stationTriplet: "500:CO:SNTL", data: [{ stationElement: { elementCode: "WTEQ" }, values: [{ date: "2026-11-24", value: 2, median: 2 }] }] },
  // Nothing but nulls, and a non-SNOTEL triplet.
  { stationTriplet: "501:CO:SNTL", data: [{ stationElement: { elementCode: "WTEQ" }, values: [{ date: "2026-11-30", value: null }] }] },
  { stationTriplet: "1:CO:SCAN", data: [{ stationElement: { elementCode: "WTEQ" }, values: [{ date: "2026-11-30", value: 1 }] }] },
];

describe("snowpack", () => {
  it("asks for a batch of stations' daily water with medians", () => {
    const url = new URL(snowpackUrl(["303:CO:SNTL", "1030:CO:SNTL"], NOW));
    expect(url.searchParams.get("stationTriplets")).toBe("303:CO:SNTL,1030:CO:SNTL");
    expect(url.searchParams.get("elements")).toBe("WTEQ");
    expect(url.searchParams.get("centralTendencyType")).toBe("MEDIAN");
  });

  it("batches stations by state, at most a batch's worth per request", () => {
    const co = Array.from({ length: SNOWPACK_BATCH * 2 + 5 }, (_, i) => station(`${100 + i}:CO:SNTL`));
    const batches = snowpackBatches([...co, station("700:UT:SNTL")]);
    expect(batches.map((b) => [b.state, b.ids.length])).toEqual([
      ["CO", SNOWPACK_BATCH],
      ["CO", SNOWPACK_BATCH],
      ["CO", 5],
      ["UT", 1],
    ]);
    expect(batches.flatMap((b) => b.ids)).toHaveLength(co.length + 1);
  });

  it("takes each station's newest reading and its median", () => {
    const readings = parseSnowpack(ANSWER);
    expect(readings.get("1030:CO:SNTL")).toEqual({ date: "2026-11-30", sweIn: 3.1, medianIn: 5.8, medianPeakIn: 25.2 });
    expect(readings.has("501:CO:SNTL")).toBe(false);
    expect(readings.has("1:CO:SCAN")).toBe(false);
    expect(() => parseSnowpack({})).toThrow();
  });

  it("works out the share of median, skipping quiet stations and tiny medians", () => {
    const ids = ["303:CO:SNTL", "1030:CO:SNTL", "1344:CO:SNTL", "500:CO:SNTL", "999:CO:SNTL"];
    const out = buildSnowpack(ids.map(station), parseSnowpack(ANSWER), NOW);
    expect(out.map((s) => [s.id, s.pctMedian])).toEqual([
      // Median 0.8″ clears the floor: 0.3 / 0.8 = 37.5, which floats to just under.
      ["303:CO:SNTL", 37],
      ["1030:CO:SNTL", 53],
      ["1344:CO:SNTL", null],
    ]);
  });

  it("leaves the percentage off a median too small to divide by", () => {
    const readings = parseSnowpack([
      { stationTriplet: "700:UT:SNTL", data: [{ stationElement: { elementCode: "WTEQ" }, values: [{ date: "2026-11-30", value: 0.4, median: 0.1 }] }] },
    ]);
    expect(buildSnowpack([station("700:UT:SNTL")], readings, NOW)[0]).toMatchObject({ sweIn: 0.4, medianIn: 0.1, pctMedian: null });
  });

  it("bands the way NRCS does", () => {
    expect(snowpackBand(null)).toBe("na");
    expect(snowpackBand(12)).toBe("lt50");
    expect(snowpackBand(50)).toBe("50");
    expect(snowpackBand(89)).toBe("70");
    expect(snowpackBand(100)).toBe("90");
    expect(snowpackBand(149)).toBe("130");
    expect(snowpackBand(400)).toBe("150");
  });
});
