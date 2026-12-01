import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  baseText,
  clockText,
  CONDITIONS_SITES,
  conditionsSite,
  hoursText,
  htmlText,
  isoTime,
  liftStatus,
  num,
  range,
  terrainCounts,
  weekday,
  zonedTime,
  type SnowReport,
  type TerrainStatus,
} from "./resort-conditions";

const DENVER = "America/Denver";

describe("CONDITIONS_SITES", () => {
  const resorts: { id: string; name: string }[] = JSON.parse(
    readFileSync(new URL("../../public/resorts.json", import.meta.url), "utf8"),
  ).resorts;

  it("names only resorts the list has, once each", () => {
    const ids = new Set(resorts.map((r) => r.id));
    for (const site of CONDITIONS_SITES) expect(ids.has(site.resortId), site.name).toBe(true);
    expect(new Set(CONDITIONS_SITES.map((s) => s.resortId)).size).toBe(CONDITIONS_SITES.length);
  });

  it("finds a site by resort id", () => {
    const keystone = conditionsSite("7d855b81e131f7cb7bdbc7b55e47a18d3ccb5e67")!;
    expect(keystone.name).toBe("Keystone");
    expect(keystone.snowReportUrl).toBe(
      "https://www.keystoneresort.com/the-mountain/mountain-conditions/snow-and-weather-report.aspx",
    );
    expect(conditionsSite("nope")).toBeNull();
  });

  it("uses Crested Butte's own page names", () => {
    const cb = CONDITIONS_SITES.find((s) => s.name === "Crested Butte")!;
    expect(cb.snowReportUrl).toBe("https://www.skicb.com/the-mountain/mountain-conditions/weather-report.aspx");
    expect(cb.terrainUrl).toBe("https://www.skicb.com/the-mountain/mountain-conditions/lift-and-terrain-status.aspx");
  });
});

describe("zonedTime", () => {
  it("reads a wall-clock time in the resort's zone, standard and daylight", () => {
    expect(zonedTime(2026, 11, 1, 9, 17, DENVER)).toBe(Date.parse("2026-12-01T16:17:00Z"));
    expect(zonedTime(2026, 6, 4, 9, 0, DENVER)).toBe(Date.parse("2026-07-04T15:00:00Z"));
  });
});

describe("value helpers", () => {
  it("reads numbers, and treats placeholders as missing", () => {
    expect(num("18")).toBe(18);
    expect(num('20"')).toBe(20);
    expect(num(0)).toBe(0);
    expect(num("--")).toBeNull();
    expect(num("")).toBeNull();
    expect(num(null)).toBeNull();
  });

  it("reads a base range", () => {
    expect(range("9 - 18")).toEqual([9, 18]);
    expect(range("18")).toEqual([18, null]);
    expect(range("--")).toEqual([null, null]);
  });

  it("reads offsets with and without a colon, and .NET's long fractions", () => {
    expect(isoTime("2026-12-01T09:14:22-0700")).toBe(Date.parse("2026-12-01T16:14:22Z"));
    expect(isoTime("2026-12-01T08:37:15.9765632-07:00")).toBe(Date.parse("2026-12-01T15:37:15.976Z"));
    expect(isoTime("soon")).toBeNull();
  });

  it("writes hours one way", () => {
    expect(clockText("09:00")).toBe("9:00 AM");
    expect(clockText("16:00")).toBe("4:00 PM");
    expect(clockText("8:30 AM")).toBe("8:30 AM");
    expect(clockText("9:00am")).toBe("9:00 AM");
    expect(hoursText("09:15", "15:15")).toBe("9:15 AM–3:15 PM");
    expect(hoursText("Closed", "Closed")).toBeNull();
    expect(hoursText("--", "4:00 PM")).toBeNull();
  });

  it("reads lift statuses, keeping ski-school-only and unknowns closed", () => {
    expect(liftStatus("open")).toBe("open");
    expect(liftStatus("lower_open")).toBe("open");
    expect(liftStatus("On-Hold")).toBe("hold");
    expect(liftStatus("Scheduled")).toBe("scheduled");
    expect(liftStatus("open_ski_ride_school_only")).toBe("closed");
    expect(liftStatus("mystery")).toBe("closed");
    expect(liftStatus(undefined)).toBe("closed");
  });

  it("knows the weekday at the resort", () => {
    // 1 AM UTC Wednesday is still Tuesday evening in Colorado.
    expect(weekday(Date.parse("2026-12-02T01:00:00Z"), DENVER)).toBe("Tuesday");
  });

  it("strips tags and entities", () => {
    expect(htmlText("Free Gondola &#8211; Town to MV")).toBe("Free Gondola – Town to MV");
    expect(htmlText("<b>Children&#8217;s</b>  Magic&nbsp;Carpet")).toBe("Children’s Magic Carpet");
  });
});

describe("baseText", () => {
  const snow = (baseIn: number | null, baseHighIn: number | null) => ({ baseIn, baseHighIn }) as SnowReport;
  it("shows one depth, a range, or nothing", () => {
    expect(baseText(snow(18, null))).toBe("18″");
    expect(baseText(snow(9, 18))).toBe("9–18″");
    expect(baseText(snow(18, 18))).toBe("18″");
    expect(baseText(snow(null, null))).toBe("—");
  });
});

describe("terrainCounts", () => {
  const terrain: TerrainStatus = {
    asOf: null,
    lifts: [
      { name: "A", status: "open", type: null, area: null, hours: null, waitMinutes: null },
      { name: "B", status: "hold", type: null, area: null, hours: null, waitMinutes: null },
    ],
    trails: [
      { name: "x", area: "", difficulty: "green", open: true, groomed: true },
      { name: "y", area: "", difficulty: "blue", open: false, groomed: true },
    ],
    reported: null,
  };

  it("counts the lists", () => {
    expect(terrainCounts(terrain)).toEqual({ liftsOpen: 1, lifts: 2, trailsOpen: 1, trails: 2, groomed: 1 });
  });

  it("leaves trail counts unknown when there's no list and no count", () => {
    const reported = { liftsOpen: 10, lifts: null, trailsOpen: null, trails: null };
    expect(terrainCounts({ ...terrain, trails: [], reported })).toEqual({
      liftsOpen: 10,
      lifts: null,
      trailsOpen: null,
      trails: null,
      groomed: 0,
    });
  });

  it("prefers the resort's own counts", () => {
    const reported = { liftsOpen: 4, lifts: 20, trailsOpen: 9, trails: 98 };
    expect(terrainCounts({ ...terrain, reported })).toEqual({ ...reported, groomed: 1 });
  });
});
