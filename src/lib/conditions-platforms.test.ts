import { describe, expect, it } from "vitest";
import { fixture, jsonFixture } from "./__fixtures__/load";
import { aspenGroomingUrl, aspenSnowUrl, parseAspenSnow, parseAspenTerrain, parseAspenTime } from "./conditions-aspen";
import {
  mtnfeedConfigUrl,
  mtnpowderFeedUrl,
  parseMtnfeedConfig,
  parseMtnpowderSnow,
  parseMtnpowderTerrain,
} from "./conditions-mtnpowder";
import { parseLovelandSnow, parseLovelandStamp, parseLovelandTerrain } from "./conditions-loveland";
import { parsePowderhornSnow, parsePowderhornTerrain } from "./conditions-powderhorn";
import { parsePowdrSnow, parsePowdrTerrain, powdrSnowUrl } from "./conditions-powdr";
import { parseTellurideSnow, parseTellurideTerrain } from "./conditions-telluride";
import { parseWolfCreekSnow, parseWolfCreekTerrain, parseWolfCreekTime, wolfCreekRows } from "./conditions-wolfcreek";
import { terrainCounts } from "./resort-conditions";

const DENVER = "America/Denver";
/** A Tuesday morning in Colorado. */
const NOW = Date.parse("2026-12-01T17:00:00Z");

describe("Powdr (Eldora)", () => {
  it("builds its API URLs", () => {
    expect(powdrSnowUrl("https://api.eldora.com")).toBe(
      "https://api.eldora.com/api/v1/dor/drupal/snow-reports?sort=date&direction=desc",
    );
  });

  it("reads the newest snow report", () => {
    expect(parsePowdrSnow(jsonFixture("powdr-eldora-snow.json"))).toEqual({
      conditions: null,
      overnightIn: 0,
      day1In: 0,
      day2In: 0,
      day7In: 8,
      baseIn: 20,
      baseHighIn: null,
      seasonIn: 10,
      updatedAt: Date.parse("2026-12-01T12:40:30Z"),
    });
    expect(() => parsePowdrSnow([])).toThrow(/no snow reports/);
  });

  const terrain = parsePowdrTerrain(jsonFixture("powdr-eldora-lifts.json"), jsonFixture("powdr-eldora-trails.json"));

  it("reads winter lifts with their hours as given", () => {
    expect(terrain.lifts).toHaveLength(10);
    expect(terrain.lifts[0]).toEqual({
      name: "Caribou",
      status: "closed",
      type: "double",
      area: "Little Hawk",
      hours: "9a-4p, T/Th/S/S",
      waitMinutes: null,
    });
  });

  it("keeps alpine runs and parks, not cross-country or uphill routes", () => {
    expect(terrain.trails).toHaveLength(63);
    expect(terrainCounts(terrain)).toEqual({ liftsOpen: 2, lifts: 10, trailsOpen: 4, trails: 63, groomed: 4 });
    expect(terrain.trails.filter((t) => t.open).map((t) => t.name)).toEqual([
      "Windmill",
      "Klondike",
      "International",
      "Hornblower",
    ]);
    expect(terrain.trails.find((t) => t.name === "Powderhorn Glades")?.difficulty).toBe("double-black");
  });

  it("has no single as-of time to give", () => {
    expect(terrain.asOf).toBeNull();
  });

  it("throws on something other than lists", () => {
    expect(() => parsePowdrTerrain({}, [])).toThrow(/isn't a list/);
  });
});

describe("MountainNews feed (Steamboat)", () => {
  it("reads the token and ids from the public config, and builds the feed URL", () => {
    const config = parseMtnfeedConfig({ resortIds: [6], bearerToken: "abc+/=" });
    expect(config).toEqual({ token: "abc+/=", resortIds: [6] });
    expect(mtnfeedConfigUrl("steamboat")).toBe("https://v4.mtnfeed.com/resorts/steamboat.json");
    expect(mtnpowderFeedUrl(config)).toBe("https://mtnpowder.com/feed/v3.json?bearer_token=abc%2B%2F%3D&resortId%5B%5D=6");
    expect(() => parseMtnfeedConfig({ resortIds: [6] })).toThrow(/no feed token/);
  });

  const feed = jsonFixture("mtnpowder-steamboat.json");

  it("reads the snow report, base range and all", () => {
    expect(parseMtnpowderSnow(feed)).toEqual({
      conditions: "Packed Powder / Machine Made",
      overnightIn: 1,
      day1In: 1,
      day2In: 1,
      day7In: 13,
      baseIn: 9,
      baseHighIn: 18,
      seasonIn: 11,
      updatedAt: Date.parse("2026-12-01T12:28:10Z"),
    });
  });

  const terrain = parseMtnpowderTerrain(feed, NOW, DENVER);

  it("reads lifts with today's hours", () => {
    expect(terrain.lifts).toHaveLength(24);
    expect(terrain.lifts[1]).toEqual({
      name: "Wild Blue Gondola Lower",
      status: "open",
      type: "Gondola",
      area: "Steamboat",
      hours: "8:30 AM–3:00 PM",
      waitMinutes: null,
    });
    // Bar-UE's Tuesday hours say "Closed".
    expect(terrain.lifts.find((l) => l.name === "Bar-UE")?.hours).toBeNull();
  });

  it("leaves out snowshoe loops, and maps the trail signs", () => {
    expect(terrain.trails).toHaveLength(196);
    expect(terrain.trails.some((t) => /snowshoe/i.test(t.area))).toBe(false);
    expect(new Set(terrain.trails.map((t) => t.difficulty))).toEqual(
      new Set(["green", "blue", "blue-black", "black", "double-black", "park"]),
    );
  });

  it("uses the resort's own counts", () => {
    expect(terrainCounts(terrain)).toEqual({ liftsOpen: 6, lifts: 23, trailsOpen: 4, trails: 184, groomed: 4 });
    expect(terrain.asOf).toBe(Date.parse("2026-12-01T16:14:22Z"));
  });

  it("counts ski-school-only as closed and a partly open run as open", () => {
    const one = (status: string) =>
      parseMtnpowderTerrain(
        { Resorts: [{ MountainAreas: [{ Name: "A", Lifts: [], Trails: [{ Name: "x", StatusEnglish: status }] }] }] },
        NOW,
        DENVER,
      ).trails[0].open;
    expect(one("open_ski_school_only")).toBe(false);
    expect(one("lower_open")).toBe(true);
  });

  it("throws on a feed without a resort", () => {
    expect(() => parseMtnpowderSnow({ Resorts: [] })).toThrow(/no resort/);
  });
});

describe("Aspen Snowmass (Aspen Mountain)", () => {
  it("builds its feed URLs", () => {
    expect(aspenSnowUrl("AspenMountain")).toBe(
      "https://www.aspensnowmass.com/AspenSnowmass/SnowReport/Feed?mountain=AspenMountain",
    );
    expect(aspenGroomingUrl("Snowmass")).toBe(
      "https://www.aspensnowmass.com/AspenSnowmass/GroomingReport/Feed?mountain=Snowmass",
    );
  });

  it("reads its time stamp in Colorado time", () => {
    expect(parseAspenTime("09:06 AM Dec 01, 2026", DENVER)).toBe(Date.parse("2026-12-01T16:06:00Z"));
    expect(parseAspenTime("12:30 PM Jul 04, 2026", DENVER)).toBe(Date.parse("2026-07-04T18:30:00Z"));
    expect(parseAspenTime("today", DENVER)).toBeNull();
  });

  it("reads the snow report, leaving out what Aspen doesn't give", () => {
    expect(parseAspenSnow(jsonFixture("aspen-mountain-snow.json"), DENVER)).toEqual({
      conditions: null,
      overnightIn: null,
      day1In: 0,
      day2In: 0,
      day7In: 3,
      baseIn: 15,
      baseHighIn: null,
      seasonIn: null,
      updatedAt: Date.parse("2026-12-01T16:06:00Z"),
    });
  });

  const terrain = parseAspenTerrain(
    jsonFixture("aspen-mountain-snow.json"),
    jsonFixture("aspen-mountain-grooming.json"),
    DENVER,
  );

  it("has lift counts but no lift list", () => {
    expect(terrain.lifts).toEqual([]);
    expect(terrainCounts(terrain)).toMatchObject({ liftsOpen: 2, lifts: 6, trailsOpen: 6, trails: 104 });
  });

  it("reads trails under their areas", () => {
    expect(terrain.trails).toHaveLength(139);
    expect(terrain.trails.find((t) => t.name === "Little Nell")).toEqual({
      name: "Little Nell",
      area: "Lower Mountain",
      difficulty: "blue",
      open: true,
      groomed: true,
    });
  });

  it("throws on a grooming report without areas", () => {
    expect(() => parseAspenTerrain(jsonFixture("aspen-mountain-snow.json"), {}, DENVER)).toThrow(/no areas/);
  });
});

describe("Telluride", () => {
  const html = fixture("telluride-snow-report.html");

  it("reads the snow report", () => {
    expect(parseTellurideSnow(html, DENVER)).toEqual({
      conditions: "Variable",
      overnightIn: 3,
      day1In: 0,
      day2In: 0,
      day7In: 0,
      baseIn: 20,
      baseHighIn: null,
      seasonIn: 24,
      updatedAt: Date.parse("2026-12-01T16:17:00Z"),
    });
  });

  const terrain = parseTellurideTerrain(html, DENVER);

  it("reads the lift table", () => {
    expect(terrain.lifts).toHaveLength(17);
    expect(terrain.lifts[0]).toEqual({
      name: "Free Gondola – Town to MV",
      status: "open",
      type: null,
      area: "Village",
      hours: "6:30 AM–11:59 PM",
      waitMinutes: null,
    });
  });

  it("reads each run once, under the first lift that serves it", () => {
    expect(terrain.trails).toHaveLength(127);
    expect(new Set(terrain.trails.map((t) => t.name)).size).toBe(127);
    expect(terrain.trails[0]).toEqual({
      name: "Meadows – South",
      area: "Chondola",
      difficulty: "green",
      open: false,
      groomed: false,
    });
  });

  it("uses the page's own counts", () => {
    expect(terrainCounts(terrain)).toEqual({ liftsOpen: 1, lifts: 17, trailsOpen: 0, trails: 149, groomed: 0 });
  });

  it("throws on a page without the report", () => {
    expect(() => parseTellurideSnow("<html></html>", DENVER)).toThrow(/no snow report/);
  });
});

describe("Loveland", () => {
  const snowHtml = fixture("loveland-snow-report.html");
  const terrainHtml = fixture("loveland-trail-report.html");

  it("reads the morning report's stamp in Colorado time", () => {
    expect(parseLovelandStamp(snowHtml, DENVER)).toBe(Date.parse("2026-12-01T13:00:00Z"));
    expect(parseLovelandStamp("<h2>5:30 AM REPORT - March 2, 2027</h2>", DENVER)).toBe(Date.parse("2027-03-02T12:30:00Z"));
  });

  it("reads the snow report, leaving out what Loveland doesn't give", () => {
    expect(parseLovelandSnow(snowHtml, DENVER)).toEqual({
      conditions: null,
      overnightIn: null,
      day1In: 0,
      day2In: 0,
      day7In: null,
      baseIn: 18,
      baseHighIn: null,
      seasonIn: 19,
      updatedAt: Date.parse("2026-12-01T13:00:00Z"),
    });
    expect(() => parseLovelandSnow("<html></html>", DENVER)).toThrow(/no snow report/);
  });

  const terrain = parseLovelandTerrain(terrainHtml, snowHtml, DENVER);

  it("reads each lift's status from its table heading", () => {
    expect(terrain.lifts.map((l) => `${l.name}:${l.status}`)).toEqual([
      "Rainbow Magic Carpet:open",
      "Chet's Dream:open",
      "Lift 2:open",
      "Ptarmigan Lift:closed",
      "Lift 3:closed",
      "Lift 4:closed",
      "Lift 6:closed",
      "Lift 7:open",
      "Lift 8:closed",
      "Lift 9:closed",
    ]);
  });

  it("reads runs from their icons, skipping each table's spacer row", () => {
    expect(terrain.trails).toHaveLength(96);
    expect(terrain.trails.slice(0, 2)).toEqual([
      { name: "All Smiles", area: "Rainbow Magic Carpet", difficulty: "green", open: false, groomed: false },
      { name: "Take Off", area: "Rainbow Magic Carpet", difficulty: "green", open: true, groomed: true },
    ]);
    expect(new Set(terrain.trails.map((t) => t.difficulty))).toEqual(
      new Set(["green", "blue", "black", "double-black", "park"]),
    );
  });

  it("takes open counts from the snow report, since the trail report skips daily closures", () => {
    expect(terrainCounts(terrain)).toEqual({ liftsOpen: 4, lifts: 10, trailsOpen: 4, trails: 94, groomed: 7 });
  });

  it("throws on a page without lift tables", () => {
    expect(() => parseLovelandTerrain("<html></html>", snowHtml, DENVER)).toThrow(/no lift tables/);
  });
});

describe("Powderhorn", () => {
  const html = fixture("powderhorn-conditions.html");

  it("reads the pre-season placeholders as missing, not zero", () => {
    expect(parsePowderhornSnow(html)).toEqual({
      conditions: null,
      overnightIn: null,
      day1In: null,
      day2In: null,
      day7In: null,
      baseIn: null,
      baseHighIn: null,
      seasonIn: null,
      updatedAt: null,
    });
  });

  it("reads the figures once they're filled in", () => {
    const stat = (n: string, l: string) =>
      `<p class="pgri-stat-n has-text-align-center wp-block-paragraph">${n}</p> <p class="pgri-stat-l has-text-align-center wp-block-paragraph">${l}</p>`;
    const filled = [stat('6"', "24 Hours"), stat('9"', "48 Hours"), stat('14"', "7 Days"), stat('32"', "Base Depth"), stat('61"', "Season Total")].join(" ");
    expect(parsePowderhornSnow(filled)).toMatchObject({ day1In: 6, day2In: 9, day7In: 14, baseIn: 32, seasonIn: 61 });
    expect(() => parsePowderhornSnow("<html></html>")).toThrow(/no snow figures/);
  });

  const terrain = parsePowderhornTerrain(html);

  it("reads lifts under their areas", () => {
    expect(terrain.lifts.map((l) => `${l.area}/${l.name}:${l.status}`)).toEqual([
      "West End/Wild West Express:closed",
      "Beginner/Explorer Conveyor:closed",
      "Beginner/Easy Rider:closed",
      "Beginner/Discovery Conveyor:closed",
      "Flat Top Flyer/Flat Top Flyer:closed",
    ]);
  });

  it("reads runs from the grooming report, parks by their tag", () => {
    expect(terrain.trails).toHaveLength(56);
    expect(terrain.trails[0]).toEqual({ name: "Whistle Pup", area: "Beginner", difficulty: "green", open: false, groomed: false });
    expect(terrain.trails.filter((t) => t.difficulty === "park").map((t) => t.name)).toEqual([
      "E–Z Terrain Park",
      "Lower Peace Park",
      "Upper Peace Park",
    ]);
    expect(terrainCounts(terrain)).toEqual({ liftsOpen: 0, lifts: 5, trailsOpen: 0, trails: 56, groomed: 0 });
  });

  it("counts a groomed run as open", () => {
    const run = (status: string) =>
      `<div class="pgri-groom alignwide"><div class="pgri-groom__area"><h3 class="pgri-groom__area-name">A</h3><div class="pgri-groom__runs">` +
      `<div class="pgri-groom__run"> <span class="pgri-groom__name"> <span class="pgri-groom__dg" style="color:#1a54d6">■</span> Blue Run </span> ` +
      `<span class="pgri-groom__status pgri-groom__status--${status}"><span class="pgri-groom__lbl">x</span></span></div></div></div></div>`;
    const lifts = '<div class="pgri-clist pgri-clist--lifts"></div> </div>';
    expect(parsePowderhornTerrain(lifts + run("groomed")).trails[0]).toEqual({
      name: "Blue Run",
      area: "A",
      difficulty: "blue",
      open: true,
      groomed: true,
    });
    expect(parsePowderhornTerrain(lifts + run("open")).trails[0]).toMatchObject({ open: true, groomed: false });
  });

  it("throws on a page without the lift list", () => {
    expect(() => parsePowderhornTerrain("<html></html>")).toThrow(/no lift list/);
  });
});

describe("Wolf Creek", () => {
  const html = fixture("wolfcreek-snow-report.html");

  it("keeps section headings out of the next row's label", () => {
    const rows = wolfCreekRows(html);
    expect(rows.get("24 hours")).toBe('0"');
    expect(rows.get("Summit Snow Depth")).toBe('39"');
    expect([...rows.keys()].some((k) => k.includes(":"))).toBe(false);
  });

  it("reads its stamp in Colorado time", () => {
    expect(parseWolfCreekTime("Dec 01, 2026 - 07:12", DENVER)).toBe(Date.parse("2026-12-01T14:12:00Z"));
    expect(parseWolfCreekTime(undefined, DENVER)).toBeNull();
  });

  it("reads the snow report, midway to summit as the base", () => {
    expect(parseWolfCreekSnow(html, DENVER)).toEqual({
      conditions: "Packed Powder/Powder with excellent early season conditions",
      overnightIn: null,
      day1In: 0,
      day2In: 0,
      day7In: 0,
      baseIn: 34,
      baseHighIn: 39,
      seasonIn: 72,
      updatedAt: Date.parse("2026-12-01T14:12:00Z"),
    });
  });

  it("gives lifts running and the share open, with no totals it doesn't publish", () => {
    const terrain = parseWolfCreekTerrain(html, DENVER);
    expect(terrain.openPercent).toBe(100);
    expect(terrainCounts(terrain)).toEqual({ liftsOpen: 10, lifts: null, trailsOpen: null, trails: null, groomed: 0 });
  });

  it("throws on a page without the report", () => {
    expect(() => parseWolfCreekSnow("<html></html>", DENVER)).toThrow(/no snow report/);
  });
});
