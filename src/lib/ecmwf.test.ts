import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseCcsdsGrib2, type CcsdsField } from "./ccsds";
import {
  bracketHour,
  cropField,
  decodeStep,
  ECMWF_MAX_STEP,
  ECMWF_STEPS,
  ecmwfFileStem,
  ecmwfGrid,
  encodeStep,
  interpolateStep,
  parseEcmwfIndex,
  PTYPE,
  PTYPE_MISSING,
  ptypeCodes,
  recentEcmwfRuns,
  stepsToFetch,
  toMillimetres,
} from "./ecmwf";

const RUN = Date.UTC(2026, 11, 10, 0) / 1000; // 10 Dec 2026 00z
const hours = (h: number) => h * 3_600_000;

describe("ECMWF runs and steps", () => {
  it("steps every 3 hours to 144, then every 6 to the last", () => {
    expect(ECMWF_STEPS.slice(0, 3)).toEqual([3, 6, 9]);
    expect(ECMWF_STEPS).toContain(144);
    expect(ECMWF_STEPS[ECMWF_STEPS.indexOf(144) + 1]).toBe(150);
    expect(ECMWF_STEPS.at(-1)).toBe(ECMWF_MAX_STEP);
    expect(ECMWF_STEPS).toHaveLength(48 + 16);
  });

  it("names files the way the portal does", () => {
    expect(ecmwfFileStem(RUN + 12 * 3600, 240)).toBe(
      "https://data.ecmwf.int/forecasts/20261210/12z/ifs/0p25/oper/20261210120000-240h-oper-fc",
    );
  });

  it("looks for 00z and 12z runs, newest first", () => {
    expect(recentEcmwfRuns(RUN * 1000 + hours(13), 3)).toEqual([RUN + 12 * 3600, RUN, RUN - 12 * 3600]);
  });

  it("fetches from the last step at or before now", () => {
    expect(stepsToFetch(RUN, RUN * 1000 + hours(7))[0]).toBe(6);
    expect(stepsToFetch(RUN, RUN * 1000 + hours(6))[0]).toBe(6);
    expect(stepsToFetch(RUN, RUN * 1000 + hours(1))[0]).toBe(3);
    expect(stepsToFetch(RUN, RUN * 1000 + hours(1))).toHaveLength(ECMWF_STEPS.length);
    expect(stepsToFetch(RUN, RUN * 1000 + hours(155))[0]).toBe(150);
    expect(stepsToFetch(RUN, RUN * 1000 + hours(155)).at(-1)).toBe(ECMWF_MAX_STEP);
  });
});

describe("parseEcmwfIndex", () => {
  // Lines as the portal writes them (10 Dec 2026 00z, step 240), plus fields Outside doesn't want.
  const line = (param: string, offset: number, length: number, extra = "") =>
    `{"domain": "g", "date": "20261210", "time": "0000", "expver": "0001", "class": "od", "type": "fc", "stream": "oper", "step": "240", "levtype": "sfc", "param": "${param}", "_offset": ${offset}, "_length": ${length}${extra}}`;
  const INDEX = [
    line("2t", 0, 700000),
    line("sf", 8520209, 486465),
    `{"domain": "g", "date": "20261210", "time": "0000", "expver": "0001", "class": "od", "type": "fc", "stream": "oper", "step": "240", "levtype": "pl", "levelist": "500", "param": "gh", "_offset": 9000000, "_length": 600000}`,
    line("ptype", 14432286, 978374),
    line("tp", 19080845, 592142),
    "",
  ].join("\n");

  it("finds tp, sf and ptype", () => {
    expect(parseEcmwfIndex(INDEX, 240)).toEqual({
      tp: { offset: 19080845, length: 592142 },
      sf: { offset: 8520209, length: 486465 },
      ptype: { offset: 14432286, length: 978374 },
    });
  });

  it("throws if a field is missing or for another step", () => {
    expect(() => parseEcmwfIndex(INDEX.replace(line("tp", 19080845, 592142), ""), 240)).toThrow("missing tp");
    expect(() => parseEcmwfIndex(INDEX, 234)).toThrow("not 234");
  });
});

describe("cropField", () => {
  /** A global 1° field whose value at each point is its longitude·1000 + latitude. */
  function globe(lo1: number): CcsdsField {
    const ni = 360, nj = 181;
    const values = new Float32Array(ni * nj);
    for (let y = 0; y < nj; y++) {
      for (let x = 0; x < ni; x++) {
        const lon = ((lo1 + x + 540) % 360) - 180;
        values[y * ni + x] = lon * 1000 + (90 - y);
      }
    }
    return { grid: { ni, nj, la1: 90, lo1, di: 1, dj: 1 }, values };
  }
  const grid = { west: -105, north: 40, step: 1, width: 3, height: 2 };

  it("cuts the same points whether the globe starts at 180° or 0°", () => {
    const expected = [-105000 + 40, -104000 + 40, -103000 + 40, -105000 + 39, -104000 + 39, -103000 + 39];
    expect([...cropField(globe(-180), grid)]).toEqual(expected);
    expect([...cropField(globe(0), grid)]).toEqual(expected);
  });

  it("refuses grids that don't line up", () => {
    expect(() => cropField(globe(-180), { ...grid, west: -104.5 })).toThrow("line up");
    expect(() => cropField(globe(-180), { ...grid, step: 0.25 })).toThrow("grid");
  });

  it("cuts a real field to the map's points", () => {
    const field = parseCcsdsGrib2(new Uint8Array(readFileSync(new URL("./__fixtures__/ecmwf-tp-colorado.grib2", import.meta.url))));
    // The fixture is 50–30° N, 115–95° W; cut Denver's corner from it.
    const cut = cropField(field, { west: -105, north: 40, step: 0.25, width: 2, height: 2 });
    const at = (lat: number, lon: number) => field.values[Math.round((50 - lat) / 0.25) * 81 + Math.round((lon + 115) / 0.25)];
    expect([...cut]).toEqual([at(40, -105), at(40, -104.75), at(39.75, -105), at(39.75, -104.75)]);
  });

  it("covers the lower 48 at 0.25°", () => {
    expect(ecmwfGrid()).toEqual({ west: -135, north: 55, step: 0.25, width: 301, height: 141 });
  });
});

describe("stored steps", () => {
  it("turns metres into millimetres and drops packing dust below zero", () => {
    expect([...toMillimetres(Float32Array.of(0.0125, -1e-7, 0))]).toEqual([Math.fround(0.0125) * 1000, 0, 0].map(Math.fround));
  });

  it("keeps ECMWF's type codes and marks anything else missing", () => {
    expect([...ptypeCodes(Float32Array.of(0, 1, 3, 5, 6, 7, 8, 12, 2, 4.0002, -1))]).toEqual([
      PTYPE.none, PTYPE.rain, PTYPE.freezingRain, PTYPE.snow, PTYPE.wetSnow, PTYPE.rainSnowMix, PTYPE.icePellets, PTYPE.freezingDrizzle,
      PTYPE_MISSING, PTYPE_MISSING, PTYPE_MISSING,
    ]);
  });

  it("round-trips through bytes", () => {
    const step = { tp: Float32Array.of(0, 1.5, 80.25), sf: Float32Array.of(0, 0.5, 70), ptype: Uint8Array.of(0, 7, 5) };
    const back = decodeStep(encodeStep(step), 3);
    expect(back).toEqual(step);
    expect(() => decodeStep(encodeStep(step), 4)).toThrow("bytes");
  });
});

describe("between steps", () => {
  it("brackets an hour by the steps around it", () => {
    expect(bracketHour(9)).toEqual({ a: 9, b: 9, t: 0 });
    expect(bracketHour(16)).toEqual({ a: 15, b: 18, t: 1 / 3 });
    expect(bracketHour(160)).toEqual({ a: 156, b: 162, t: 4 / 6 });
    expect(bracketHour(2)).toBeNull();
    expect(bracketHour(241)).toBeNull();
  });

  it("spreads what falls evenly between them, with the later type", () => {
    const a = { tp: Float32Array.from([0, 4]), sf: Float32Array.from([0, 2]), ptype: Uint8Array.from([0, 1]) };
    const b = { tp: Float32Array.from([3, 10]), sf: Float32Array.from([3, 2]), ptype: Uint8Array.from([5, 1]) };
    const mid = interpolateStep(a, b, 1 / 3);
    expect([...mid.tp]).toEqual([1, 6]);
    expect([...mid.sf]).toEqual([1, 2]);
    expect(mid.ptype).toBe(b.ptype);
  });
});
