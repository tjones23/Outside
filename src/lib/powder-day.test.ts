import { describe, expect, it } from "vitest";
import { freshHighlight, freshLevel, freshLine, freshSnow, type FreshSnow } from "./powder-day";
import type { BlendDay, BlendHour, SnowKind } from "./types";

/** A 6 AM–6 AM day whose hours snow as `snowAt` says. */
function day(date: string, snowAt: (hour: number) => number, kind: SnowKind | null = "powder"): BlendDay {
  const hours: BlendHour[] = Array.from({ length: 24 }, (_, k) => {
    const hour = (6 + k) % 24;
    const snowIn = snowAt(hour);
    return { time: k, hour, snowIn, precipIn: snowIn / 12, rainIn: 0, kind: snowIn > 0 ? kind : null, tempF: 20, windMph: null, gustMph: null };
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
    expect(freshSnow(days, 1)).toEqual({ inches: 12, overnightIn: 8.5, duringIn: 3.5, level: "powder" });
  });

  it("counts a storm while the lifts run", () => {
    // Dry overnight, then 9 AM–4 PM at half an inch an hour.
    const skiing = (h: number) => (h >= 9 && h < 16 ? 0.5 : 0);
    const days = [dry("2026-12-01"), day("2026-12-02", skiing)];
    expect(freshSnow(days, 1)).toEqual({ inches: 3.5, overnightIn: 0, duringIn: 3.5, level: "powder" });
  });

  it("leaves snow after 4 PM to the next day", () => {
    const evening = (h: number) => (h >= 16 && h < 22 ? 1 : 0);
    const days = [dry("2026-12-01"), day("2026-12-02", evening), dry("2026-12-03")];
    expect(freshSnow(days, 1)?.level).toBeNull();
    expect(freshSnow(days, 2)).toEqual({ inches: 6, overnightIn: 6, duringIn: 0, level: "powder" });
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
    expect(freshSnow([today], 0)).toEqual({ inches: 4, overnightIn: 0, duringIn: 4, level: "powder" });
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
    return { inches, overnightIn, duringIn, level: freshLevel(inches) };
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

describe("freshHighlight", () => {
  it("washes a powder day, edges a coating, and leaves the rest plain", () => {
    expect(freshHighlight("powder")).toContain("bg-powder/10");
    expect(freshHighlight("coating")).toContain("inset_2px");
    expect(freshHighlight("dusting")).toBe("");
    expect(freshHighlight(null)).toBe("");
  });
});
