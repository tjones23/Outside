import { describe, expect, it } from "vitest";
import { freshHighlight, freshLevel, freshLine, freshSnow, isPowderDay, qualityBadge, qualityNote, type FreshSnow } from "./powder-day";
import type { BlendDay, BlendHour, SnowKind } from "./types";

/** A 6 AM–6 AM day whose hours snow as `snowAt` says. */
function day(
  date: string,
  snowAt: (hour: number) => number,
  kind: SnowKind | null = "powder",
  rainAt: (hour: number) => number = () => 0,
  tempF = 20,
): BlendDay {
  const hours: BlendHour[] = Array.from({ length: 24 }, (_, k) => {
    const hour = (6 + k) % 24;
    const snowIn = snowAt(hour);
    const rainIn = rainAt(hour);
    return { time: k, hour, snowIn, precipIn: snowIn / 12 + rainIn, rainIn, kind: snowIn > 0 ? kind : null, tempF, windMph: null, gustMph: null };
  });
  return {
    date, nightOnly: false, dayIn: null, nightIn: null, dayKind: null, nightKind: null,
    precipIn: null, ratio: null, high: null, low: null, hours,
    snowIn: null, lowIn: null, highIn: null, models: [],
  };
}

const dry = (d: string) => day(d, () => 0);

describe("freshLevel", () => {
  it("sorts inches into levels", () => {
    expect(freshLevel(0.1)).toBeNull();
    expect(freshLevel(0.25)).toBe("dusting");
    expect(freshLevel(1)).toBe("coating");
    expect(freshLevel(2.9)).toBe("coating");
    expect(freshLevel(3)).toBe("powder");
    expect(freshLevel(14)).toBe("powder");
  });
});

describe("freshSnow", () => {
  it("counts 4 PM the day before through 4 PM", () => {
    // Half an inch every hour, all day long: 4 PM–6 AM is 14 hours, 6 AM–4 PM ten more.
    const days = [day("2026-12-01", () => 0.5), day("2026-12-02", () => 0.5)];
    expect(freshSnow(days, 1)).toMatchObject({ inches: 12, overnightIn: 8.5, duringIn: 3.5, level: "powder" });
  });

  it("counts a storm while the lifts run", () => {
    // Dry overnight, then 9 AM–4 PM at half an inch an hour.
    const skiing = (h: number) => (h >= 9 && h < 16 ? 0.5 : 0);
    const days = [dry("2026-12-01"), day("2026-12-02", skiing)];
    expect(freshSnow(days, 1)).toMatchObject({ inches: 3.5, overnightIn: 0, duringIn: 3.5, level: "powder" });
  });

  it("leaves snow after 4 PM to the next day", () => {
    const evening = (h: number) => (h >= 16 && h < 22 ? 1 : 0);
    const days = [dry("2026-12-01"), day("2026-12-02", evening), dry("2026-12-03")];
    expect(freshSnow(days, 1)?.level).toBeNull();
    expect(freshSnow(days, 2)).toMatchObject({ inches: 6, overnightIn: 6, duringIn: 0, level: "powder" });
  });

  it("leaves out snow mixed with rain or ice", () => {
    const days = [day("2026-12-01", () => 1, "mix"), dry("2026-12-02")];
    expect(freshSnow(days, 1)?.level).toBeNull();
  });

  it("calls an overnight coating a coating", () => {
    const days = [day("2026-12-01", (h) => (h >= 0 && h < 3 ? 0.6 : 0)), dry("2026-12-02")];
    expect(freshSnow(days, 1)).toMatchObject({ inches: 1.8, level: "coating" });
  });

  it("counts what's left of the first row's ski day", () => {
    const today = day("2026-12-01", () => 1);
    today.hours = today.hours.filter((h) => h.hour >= 12 || h.hour < 6); // Noon now.
    expect(freshSnow([today], 0)).toMatchObject({ inches: 4, overnightIn: 0, duringIn: 4, level: "powder" });
  });

  it("has nothing for a night alone", () => {
    const tonight = { ...day("2026-12-01", () => 1), nightOnly: true };
    tonight.hours = tonight.hours.filter((h) => h.hour >= 18 || h.hour < 6);
    expect(freshSnow([tonight], 0)).toBeNull();
  });
});

describe("freshLine", () => {
  const fresh = (overnightIn: number, duringIn: number): FreshSnow => {
    const inches = Math.round((overnightIn + duringIn) * 10) / 10;
    const level = freshLevel(inches);
    return {
      inches, overnightIn, duringIn, powderIn: inches, heavyIn: 0, rainBeforeIn: 0, rainDuringIn: 0, coverIn: inches,
      refreezes: false, rainFreezes: false, rightSideUp: null, level, quality: level ? "powder" : null,
      window: { before: [], overnight: [], during: [] },
    };
  };

  it("says when the snow comes", () => {
    expect(freshLine(fresh(5, 0))).toBe("Powder day: about 5″ overnight, fresh by the 9 AM open");
    expect(freshLine(fresh(0, 4))).toBe("Powder day: about 4″ falling while the lifts run (9 AM–4 PM)");
    expect(freshLine(fresh(4, 3))).toBe("Powder day: 4″ overnight, then 3″ more while the lifts run (9 AM–4 PM)");
    expect(freshLine(fresh(1.5, 0))).toBe("Fresh coating: about 1.5″ overnight, fresh by the 9 AM open");
  });

  it("leaves out a share too small to matter", () => {
    expect(freshLine(fresh(6, 0.4))).toBe("Powder day: about 6.4″ overnight, fresh by the 9 AM open");
    expect(freshLine(fresh(0.2, 3))).toBe("Powder day: about 3.2″ falling while the lifts run (9 AM–4 PM)");
  });

  it("has nothing for a day without fresh snow", () => {
    expect(freshLine(fresh(0, 0.1))).toBeNull();
    expect(freshLine(null)).toBeNull();
  });
});

describe("snow quality", () => {
  const overnight = (h: number) => (h >= 18 || h < 6 ? 0.5 : 0); // 6″ overnight.

  it("calls light, dry overnight snow the real thing", () => {
    const days = [day("2026-12-01", overnight), dry("2026-12-02")];
    const f = freshSnow(days, 1)!;
    expect(f).toMatchObject({ level: "powder", quality: "powder", powderIn: 6, heavyIn: 0 });
    expect(isPowderDay(f)).toBe(true);
    expect(qualityBadge(f)).toEqual({ label: "Powder", quality: "powder" });
    expect(qualityNote(f)).toContain("real money");
  });

  it("calls heavy, wet overnight snow a groomer day, not a powder day", () => {
    const days = [day("2026-12-01", overnight, "heavy"), dry("2026-12-02")];
    const f = freshSnow(days, 1)!;
    expect(f).toMatchObject({ level: "powder", quality: "heavy", powderIn: 0, heavyIn: 6 });
    expect(isPowderDay(f)).toBe(false);
    expect(qualityBadge(f)?.label).toBe("Groomers");
    expect(freshLine(f)).toBe("Heavy, wet snow: about 6″ overnight, fresh by the 9 AM open");
    expect(qualityNote(f)).toContain("trees");
  });

  it("calls rain while the lifts run a rain day, whatever fell overnight", () => {
    const rainy = (h: number) => (h >= 11 && h < 15 ? 0.05 : 0);
    const days = [day("2026-12-01", overnight), day("2026-12-02", () => 0, "powder", rainy, 36)];
    const f = freshSnow(days, 1)!;
    expect(f).toMatchObject({ inches: 6, quality: "rain", rainDuringIn: 0.2, rainFreezes: false });
    expect(isPowderDay(f)).toBe(false);
    expect(freshLine(f)).toBe("Rain on the hill: .20″ of rain while the lifts run (9 AM–4 PM)");
    expect(qualityNote(f)).toContain("get it early");
  });

  it("calls rain the day before, then a freeze and a little snow, an icy crust", () => {
    const rainy = (h: number) => (h >= 10 && h < 14 ? 0.1 : 0);
    const light = (h: number) => (h >= 0 && h < 4 ? 0.5 : 0); // 2″ before dawn, the row before's last hours.
    const days = [day("2026-12-01", light, "powder", rainy, 30), dry("2026-12-02")];
    const f = freshSnow(days, 1)!;
    expect(f).toMatchObject({ level: "coating", quality: "crust", rainBeforeIn: 0.4, coverIn: 2, refreezes: true });
    expect(qualityBadge(f)?.label).toBe("Icy");
    expect(freshLine(f)).toBe("Icy rain crust: .40″ of rain since yesterday morning, then only 2″ of snow on top");
  });

  it("calls rain that runs right up to the open in the cold icy", () => {
    const rainy = (h: number) => (h >= 2 && h < 6 ? 0.05 : 0);
    const days = [day("2026-12-01", () => 0, "powder", rainy, 25), dry("2026-12-02")];
    expect(freshSnow(days, 1)).toMatchObject({ quality: "crust", refreezes: true });
  });

  it("calls freezing rain while the lifts run sleet", () => {
    const icy = (h: number) => (h >= 10 && h < 14 ? 0.05 : 0);
    const days = [dry("2026-12-01"), day("2026-12-02", () => 0, "powder", icy, 28)];
    const f = freshSnow(days, 1)!;
    expect(f).toMatchObject({ quality: "rain", rainFreezes: true });
    expect(qualityBadge(f)?.label).toBe("Sleet");
    expect(freshLine(f)).toBe("Sleet and freezing rain: .20″ of ice while the lifts run (9 AM–4 PM)");
  });

  it("calls rain with no freeze after slushy, not icy", () => {
    const rainy = (h: number) => (h >= 10 && h < 14 ? 0.1 : 0);
    const days = [day("2026-12-01", () => 0, "powder", rainy, 38), day("2026-12-02", () => 0, "powder", () => 0, 38)];
    const f = freshSnow(days, 1)!;
    expect(f).toMatchObject({ quality: "crust", refreezes: false, level: null });
    expect(freshLine(f)).toBe("Rain-soaked: .40″ of rain since yesterday morning and no new snow to cover it");
  });

  it("lets a deep dump bury the day before's rain crust", () => {
    const rainy = (h: number) => (h >= 10 && h < 14 ? 0.1 : 0);
    const dump = (h: number) => (h >= 16 || h < 6 ? 0.6 : 0); // 8.4″ from 4 PM on.
    const days = [day("2026-12-01", dump, "powder", rainy, 28), dry("2026-12-02")];
    const f = freshSnow(days, 1)!;
    expect(f).toMatchObject({ quality: "powder", level: "powder" });
    expect(f.coverIn).toBeGreaterThanOrEqual(6);
    expect(qualityNote(f)).toContain("buries yesterday's rain crust");
  });

  it("counts a little water in heavy snow as snow, not rain", () => {
    const days = [dry("2026-12-01"), day("2026-12-02", (h) => (h >= 9 && h < 16 ? 1 : 0), "heavy", (h) => (h >= 9 && h < 16 ? 0.02 : 0), 33)];
    expect(freshSnow(days, 1)).toMatchObject({ quality: "heavy", rainDuringIn: 0 });
  });

  it("ignores rain more than a day back", () => {
    const rainy = (h: number) => (h >= 10 && h < 14 ? 0.1 : 0);
    const days = [day("2026-11-30", () => 0, "powder", rainy), dry("2026-12-01"), day("2026-12-02", (h) => (h === 7 ? 4 : 0))];
    expect(freshSnow(days, 2)?.quality).toBe("powder");
  });

  it("tells right side up from upside down", () => {
    const heavyThenLight: BlendDay = day("2026-12-01", overnight);
    heavyThenLight.hours = heavyThenLight.hours.map((h) => (h.hour >= 18 && h.snowIn > 0 ? { ...h, kind: "heavy" } : h));
    const days = [heavyThenLight, dry("2026-12-02")];
    const f = freshSnow(days, 1)!;
    expect(f).toMatchObject({ heavyIn: 3, powderIn: 3, quality: "powder", rightSideUp: true });
    expect(qualityNote(f)).toContain("right side up");

    const lightThenHeavy: BlendDay = day("2026-12-01", overnight);
    lightThenHeavy.hours = lightThenHeavy.hours.map((h) => (h.hour < 6 && h.snowIn > 0 ? { ...h, kind: "heavy" } : h));
    expect(freshSnow([lightThenHeavy, dry("2026-12-02")], 1)).toMatchObject({ rightSideUp: false });
  });

  it("leaves a plain dry day alone", () => {
    const f = freshSnow([dry("2026-12-01"), dry("2026-12-02")], 1)!;
    expect(f.quality).toBeNull();
    expect(freshLine(f)).toBeNull();
    expect(qualityBadge(f)).toBeNull();
  });
});

describe("freshHighlight", () => {
  it("marks the wrong kinds of snow apart from powder", () => {
    expect(freshHighlight("powder", "heavy")).toContain("snow-heavy");
    expect(freshHighlight("powder", "rain")).toContain("color-rain");
    expect(freshHighlight(null, "crust")).toContain("muted-dim");
  });

  it("washes a powder day, edges a coating, and leaves the rest plain", () => {
    expect(freshHighlight("powder")).toContain("bg-powder/10");
    expect(freshHighlight("coating")).toContain("inset_2px");
    expect(freshHighlight("dusting")).toBe("");
    expect(freshHighlight(null)).toBe("");
  });
});
