import { describe, expect, it } from "vitest";
import type { EcmwfGrid, EcmwfStep } from "./ecmwf";
import { ECMWF_STEPS } from "./ecmwf";
import {
  buildFrame,
  dailyTotals,
  ECMWF_PALETTE,
  ecmwfFrames,
  ecmwfPaletteIndex,
  ecmwfTileUrl,
  framesToShow,
  knownTimeZone,
  parseSpan,
  renderEcmwfTile,
  tileTouchesGrid,
} from "./ecmwf-render";
import { lonToPixel, latToPixel, TILE_SIZE } from "./mrms";

const RUN = Date.UTC(2026, 11, 11, 0) / 1000;
const at = (h: number) => (RUN + h * 3600) * 1000;
const MM = 25.4;

/** A 3 × 2 grid over Colorado at 1°, with values in north-west-first order. */
const GRID: EcmwfGrid = { west: -106, north: 40, step: 1, width: 3, height: 2 };
const step = (tp: number[], sf: number[], ptype: number[] = tp.map(() => 0)): EcmwfStep => ({
  tp: Float32Array.from(tp),
  sf: Float32Array.from(sf),
  ptype: Uint8Array.from(ptype),
});

describe("buildFrame", () => {
  const from = step([0, 0, 0, 5, 10, 10], [0, 0, 0, 0, 0, 10]);
  const to = step([0, 10, 10, 15, 20, 9.99], [0, 10, 5, 2, 0, 10], [0, 5, 7, 3, 1, 0]);

  it("totals what fell between the steps and sorts it by snow share", () => {
    const f = buildFrame("total", from, to, 6, GRID);
    expect([...f.amount]).toEqual([0, 10, 10, 10, 10, 0].map(Math.fround));
    // nothing, all snow, half snow (mix), a fifth snow (rain), rain, and a total that shrank (nothing)
    expect([...f.kind]).toEqual([0, 2, 3, 1, 1, 0]);
  });

  it("averages rates over the hours and calls freezing types ice", () => {
    const f = buildFrame("rate", from, to, 5, GRID);
    expect([...f.amount]).toEqual([0, 2, 2, 2, 2, 0]);
    expect([...f.kind]).toEqual([0, 2, 3, 4, 1, 0]);
  });

  it("refuses steps out of order", () => {
    expect(() => buildFrame("total", to, from, 0, GRID)).toThrow("later");
  });
});

describe("ecmwfPaletteIndex", () => {
  it("bins by inches, with each kind's 14 colors after the clear index", () => {
    expect(ECMWF_PALETTE).toHaveLength(56);
    expect(ecmwfPaletteIndex("total", 0.009 * MM, 1)).toBe(0);
    expect(ecmwfPaletteIndex("total", 0.01 * MM, 1)).toBe(1);
    expect(ecmwfPaletteIndex("total", 1 * MM, 1)).toBe(7);
    expect(ecmwfPaletteIndex("total", 1 * MM, 2)).toBe(14 + 7);
    expect(ecmwfPaletteIndex("total", 50 * MM, 3)).toBe(28 + 14);
    expect(ecmwfPaletteIndex("rate", 0.005 * MM, 4)).toBe(42 + 1);
    expect(ecmwfPaletteIndex("total", 5 * MM, 0)).toBe(0);
  });
});

describe("framesToShow", () => {
  const steps = [18, 21, 24, 27, 30, 33, 36, 72, 75, 78, 81, 84, 144, 150, 156, 240];

  it("starts after the last step at or before now, 3-hourly then 6-hourly", () => {
    const shown = framesToShow(RUN, steps, at(22));
    expect(shown.base).toBe(21);
    expect(shown.map((f) => f.to)).toEqual([24, 27, 30, 33, 36, 72, 75, 78, 81, 84, 144, 150, 156, 240]);
    const later = framesToShow(RUN, steps, at(80));
    expect(later.base).toBe(78);
    // From 78 on, 3-hourly to 150 (72 h past base), then 6-hourly.
    expect(later.map((f) => f.to)).toEqual([81, 84, 144, 150, 156, 240]);
  });

  it("thins 3-hourly steps to 6-hourly past three days", () => {
    const threes = Array.from({ length: 48 }, (_, k) => 3 + 3 * k);
    const shown = framesToShow(RUN, threes, at(0));
    expect(shown.base).toBe(3);
    expect(shown.filter((f) => f.to - 3 < 72).every((f, i) => f.to === 6 + 3 * i)).toBe(true);
    expect(shown.filter((f) => f.to - 3 >= 72).map((f) => f.to)).toEqual([78, 84, 90, 96, 102, 108, 114, 120, 126, 132, 138, 144]);
  });

  it("pairs each frame with the step just before it, for rates", () => {
    const shown = framesToShow(RUN, [6, 9, 12], at(7));
    expect([...shown]).toEqual([{ from: 6, to: 9 }, { from: 9, to: 12 }]);
  });

  it("shows nothing from a single step", () => {
    expect([...framesToShow(RUN, [18], at(30))]).toEqual([]);
  });
});

describe("dailyTotals", () => {
  const all = [...ECMWF_STEPS];

  it("runs to 9 a.m. each day in the zone, from the base", () => {
    // 9 a.m. in Denver is 16Z in December.
    const daily = dailyTotals(RUN, all, at(22), "America/Denver");
    expect(daily.base).toBe(21);
    expect(daily.hours).toEqual([40, 64, 88, 112, 136, 160, 184, 208, 232]);
    expect(dailyTotals(RUN, all, at(22), "America/New_York").hours[0]).toBe(38);
    expect(dailyTotals(RUN, all, at(1), "UTC").hours).toEqual([9, 33, 57, 81, 105, 129, 153, 177, 201, 225]);
  });

  it("includes this morning's 9 a.m. while it's still ahead", () => {
    expect(dailyTotals(RUN, all, at(14), "America/Denver").hours[0]).toBe(16);
  });

  it("follows the clock change", () => {
    // 2027-03-14 is the spring change: 9 a.m. in Denver moves from 16Z to 15Z.
    const run = Date.UTC(2027, 2, 10, 0) / 1000;
    const hours = dailyTotals(run, all, (run + 3600) * 1000, "America/Denver").hours;
    expect(hours.map((h) => new Date((run + h * 3600) * 1000).getUTCHours())).toEqual([16, 16, 16, 16, 15, 15, 15, 15, 15, 15]);
  });

  it("needs the steps either side of each morning", () => {
    const partial = all.filter((s) => s <= 66);
    expect(dailyTotals(RUN, partial, at(22), "America/Denver").hours).toEqual([40, 64]);
    expect(dailyTotals(RUN, partial.filter((s) => s !== 42), at(22), "America/Denver").hours).toEqual([64]);
    expect(dailyTotals(RUN, [18], at(22), "UTC").hours).toEqual([]);
  });

  it("accepts only zones the runtime knows", () => {
    expect(knownTimeZone("America/Denver")).toBe("America/Denver");
    expect(knownTimeZone("Not/AZone")).toBeNull();
    expect(knownTimeZone(null)).toBeNull();
  });
});

describe("tile URLs", () => {
  it("measure daily totals from the base and rates from the step before", () => {
    const total = ecmwfFrames("total", RUN, [6, 9, 12, 33, 36], at(7), "UTC");
    const rate = ecmwfFrames("rate", RUN, [6, 9, 12], at(7));
    expect(total.map((f) => f.url)).toEqual([ecmwfTileUrl("total", RUN, 6, 9), ecmwfTileUrl("total", RUN, 6, 33)]);
    expect(rate.map((f) => f.url)).toEqual([ecmwfTileUrl("rate", RUN, 6, 9), ecmwfTileUrl("rate", RUN, 9, 12)]);
    expect(total.map((f) => f.time)).toEqual([RUN + 9 * 3600, RUN + 33 * 3600]);
    expect(ecmwfTileUrl("total", RUN, 6, 12)).toBe(`/api/ecmwf/total/${RUN}/6-12/{z}/{x}/{y}.png?v=1`);
  });

  it("parse their spans", () => {
    expect(parseSpan("18-240")).toEqual({ from: 18, to: 240 });
    expect(parseSpan("24-18")).toBeNull();
    expect(parseSpan("x-1")).toBeNull();
  });
});

describe("renderEcmwfTile", () => {
  /** The tile at zoom `z` holding a point. */
  const tileAt = (lat: number, lon: number, z: number) => ({
    x: Math.floor(lonToPixel(lon, z) / TILE_SIZE),
    y: Math.floor(latToPixel(lat, z) / TILE_SIZE),
  });

  it("draws blended color where precipitation is and nothing elsewhere", () => {
    // Snow everywhere: 1 inch of water at every point but the south-east one.
    const tp = [1, 1, 1, 1, 1, 0].map((x) => x * MM);
    const frame = buildFrame("total", step(tp.map(() => 0), tp.map(() => 0)), step(tp, tp), 6, GRID);
    const { x, y } = tileAt(39.5, -105, 6);
    const out = new Uint8Array(TILE_SIZE * TILE_SIZE);
    expect(renderEcmwfTile("total", frame, 6, x, y, out)).toBe(true);
    const counts = new Map<number, number>();
    for (const v of out) counts.set(v, (counts.get(v) ?? 0) + 1);
    // Only snow colors (15–28) and clear; the full inch shows as snow's 1-inch step (21).
    expect([...counts.keys()].every((v) => v === 0 || (v >= 15 && v <= 28))).toBe(true);
    expect(counts.get(14 + 7)).toBeGreaterThan(0);
  });

  it("returns false for a tile away from the grid or with nothing falling", () => {
    const frame = buildFrame("total", step([0, 0, 0, 0, 0, 0], [0, 0, 0, 0, 0, 0]), step([0, 0, 0, 0, 0, 0], [0, 0, 0, 0, 0, 0]), 6, GRID);
    const out = new Uint8Array(TILE_SIZE * TILE_SIZE);
    const { x, y } = tileAt(39.5, -105, 6);
    expect(renderEcmwfTile("total", frame, 6, x, y, out)).toBe(false);
    const far = tileAt(10, 30, 6);
    expect(tileTouchesGrid(GRID, 6, far.x, far.y)).toBe(false);
  });
});
