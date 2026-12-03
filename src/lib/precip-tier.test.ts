import { describe, expect, it } from "vitest";
import { blizzardHours, blizzardWind, hourPhase, hourTier, rainTier, snowTier, windLevel } from "./precip-tier";
import type { BlendHour } from "./types";

const hour = (over: Partial<BlendHour>): BlendHour => ({
  time: 0, hour: 6, snowIn: 0, precipIn: 0, rainIn: 0, kind: null, tempF: 20, windMph: 5, gustMph: 10, ...over,
});

describe("tiers", () => {
  it("splits snow at half an inch and an inch an hour", () => {
    expect(snowTier(0)).toBeNull();
    expect(snowTier(0.2)).toBe("light");
    expect(snowTier(0.5)).toBe("moderate");
    expect(snowTier(1)).toBe("heavy");
  });

  it("splits rain at a tenth and three tenths of water an hour", () => {
    expect(rainTier(0.005)).toBeNull();
    expect(rainTier(0.05)).toBe("light");
    expect(rainTier(0.1)).toBe("moderate");
    expect(rainTier(0.4)).toBe("heavy");
  });

  it("rates an hour by its snow when any falls", () => {
    expect(hourTier(hour({ snowIn: 0.3, rainIn: 0.35, kind: "mix" }))).toBe("light");
    expect(hourTier(hour({ rainIn: 0.35 }))).toBe("heavy");
  });
});

describe("hourPhase", () => {
  it("tells snow, mix, rain and dry apart", () => {
    expect(hourPhase(hour({ snowIn: 0.4, kind: "powder" }))).toBe("snow");
    expect(hourPhase(hour({ snowIn: 0.4, rainIn: 0.1, kind: "mix" }))).toBe("mix");
    expect(hourPhase(hour({ rainIn: 0.1 }))).toBe("rain");
    expect(hourPhase(hour({}))).toBeNull();
  });
});

describe("blizzards", () => {
  it("needs 35 mph sustained, or gusts of 35 on 25 sustained", () => {
    expect(blizzardWind({ windMph: 36, gustMph: null })).toBe(true);
    expect(blizzardWind({ windMph: 26, gustMph: 40 })).toBe(true);
    expect(blizzardWind({ windMph: 18, gustMph: 40 })).toBe(false);
    expect(blizzardWind({ windMph: null, gustMph: null })).toBe(false);
  });

  it("needs three hours running of snow in that wind", () => {
    const storm = hour({ snowIn: 0.6, kind: "powder", windMph: 38, gustMph: 50 });
    const calm = hour({ snowIn: 0.6, kind: "powder" });
    expect(blizzardHours([storm, storm, calm, storm, storm, storm, calm])).toEqual([false, false, false, true, true, true, false]);
    expect(blizzardHours([calm, storm, storm, storm])).toEqual([false, true, true, true]);
  });

  it("isn't one in a mix or without snow falling", () => {
    const mix = hour({ snowIn: 0.6, rainIn: 0.1, kind: "mix", windMph: 40 });
    const dry = hour({ windMph: 40 });
    expect(blizzardHours([mix, mix, mix])).toEqual([false, false, false]);
    expect(blizzardHours([dry, dry, dry])).toEqual([false, false, false]);
  });

  it("grades the wind strip", () => {
    expect(windLevel({ windMph: 5, gustMph: 10 })).toBe(0);
    expect(windLevel({ windMph: 16, gustMph: 20 })).toBe(1);
    expect(windLevel({ windMph: 20, gustMph: 38 })).toBe(2);
    expect(windLevel({ windMph: 36, gustMph: 50 })).toBe(3);
  });
});
