import { describe, expect, it } from "vitest";
import { fixture } from "./__fixtures__/load";
import {
  conditionsSite,
  inlineData,
  parseSnowReport,
  parseTerrainStatus,
  parseUpdatedText,
  snowReportUrl,
  terrainCounts,
  terrainUrl,
} from "./resort-conditions";

const KEYSTONE_ID = "7d855b81e131f7cb7bdbc7b55e47a18d3ccb5e67";

describe("conditionsSite", () => {
  it("knows Keystone by its resort id, and its two pages", () => {
    const site = conditionsSite(KEYSTONE_ID)!;
    expect(site.name).toBe("Keystone");
    expect(snowReportUrl(site)).toBe(
      "https://www.keystoneresort.com/the-mountain/mountain-conditions/snow-and-weather-report.aspx",
    );
    expect(terrainUrl(site)).toBe(
      "https://www.keystoneresort.com/the-mountain/mountain-conditions/terrain-and-lift-status.aspx",
    );
  });

  it("has nothing for other resorts", () => {
    expect(conditionsSite("nope")).toBeNull();
  });
});

describe("inlineData", () => {
  it("reads each assignment, with semicolons and braces inside strings", () => {
    const html = `<script>FR.x = {"a":"b; }","c":[1,{"d":"\\"}"}]}; FR.y = 3; FR.x = [{"e":1}];</script>`;
    expect(inlineData(html, "x")).toEqual([{ a: "b; }", c: [1, { d: '"}' }] }, [{ e: 1 }]]);
    expect(inlineData(html, "y")).toEqual([]);
    expect(inlineData(html, "z")).toEqual([]);
  });

  it("skips one that isn't JSON and keeps going", () => {
    expect(inlineData(`FR.x = {a: 1}; FR.x = {"a":2};`, "x")).toEqual([{ a: 2 }]);
  });
});

describe("parseUpdatedText", () => {
  it("reads the resort's stamp in its own time zone", () => {
    expect(parseUpdatedText("Updated December 01, 2026 at 5:58 AM MST")).toBe(Date.parse("2026-12-01T12:58:00Z"));
    expect(parseUpdatedText("Updated March 9, 2026 at 12:05 PM MDT")).toBe(Date.parse("2026-03-09T18:05:00Z"));
    expect(parseUpdatedText("Updated March 9, 2026 at 12:05 AM PST")).toBe(Date.parse("2026-03-09T08:05:00Z"));
  });

  it("gives up on what it can't read", () => {
    expect(parseUpdatedText("Updated recently")).toBeNull();
    expect(parseUpdatedText("Updated December 01, 2026 at 5:58 AM CET")).toBeNull();
  });
});

describe("parseSnowReport (Keystone)", () => {
  it("reads the report", () => {
    expect(parseSnowReport(fixture("keystone-snow-report.html"))).toEqual({
      conditions: "Early Season",
      overnightIn: 0,
      day1In: 0,
      day2In: 0,
      day7In: 11,
      baseIn: 18,
      seasonIn: 30,
      updatedAt: Date.parse("2026-12-01T12:58:00Z"),
      updatedText: "Updated December 01, 2026 at 5:58 AM MST",
    });
  });

  it("leaves out what the resort left blank", () => {
    const html = `FR.snowReportData = {"BaseDepth":{"Inches":"","Centimeters":""},"CurrentSeason":{"Inches":"--"}};`;
    const report = parseSnowReport(html);
    expect(report.baseIn).toBeNull();
    expect(report.seasonIn).toBeNull();
    expect(report.conditions).toBeNull();
    expect(report.updatedAt).toBeNull();
  });

  it("throws on a page without the report, rather than reporting no snow", () => {
    expect(() => parseSnowReport("<html>The system cannot process your request.</html>")).toThrow(/no snow report/);
  });
});

describe("parseTerrainStatus (Keystone)", () => {
  const terrain = parseTerrainStatus(fixture("keystone-terrain.html"));

  it("reads every lift once, with its hours", () => {
    expect(terrain.lifts).toHaveLength(21);
    expect(terrain.lifts[1]).toEqual({
      name: "River Run Gondola",
      status: "scheduled",
      type: "gondola",
      area: "Dercum Mountain",
      opens: "09:00",
      closes: "16:00",
      waitMinutes: 0,
    });
    expect(terrain.lifts[0]).toMatchObject({ name: "Bergman Express", status: "closed", waitMinutes: null });
  });

  it("reads every trail under its area", () => {
    expect(terrain.trails).toHaveLength(144);
    expect(terrain.trails[0]).toEqual({ name: "Miners", area: "Bergman", difficulty: "green", open: false, groomed: false });
    expect(terrain.trails.find((t) => t.name === "The Edge")).toMatchObject({ difficulty: "black", open: true, groomed: true });
    expect(new Set(terrain.trails.map((t) => t.difficulty))).toEqual(
      new Set(["green", "blue", "black", "double-black", "park"]),
    );
  });

  it("takes the feed's own time", () => {
    expect(terrain.asOf).toBe(Date.parse("2026-12-01T15:37:15.976Z"));
  });

  it("counts what's open", () => {
    expect(terrainCounts(terrain)).toEqual({ liftsOpen: 0, lifts: 21, trailsOpen: 14, trails: 144, groomed: 14 });
  });

  it("reads the numeric copy of the feed the same way", () => {
    const html = fixture("keystone-terrain.html");
    const numericOnly = html.slice(0, html.lastIndexOf("FR.TerrainStatusFeed"));
    const numeric = parseTerrainStatus(numericOnly);
    expect(numeric.asOf).toBe(1796139435976);
    expect(numeric.lifts.map((l) => l.status)).toEqual(terrain.lifts.map((l) => l.status));
    expect(numeric.trails).toEqual(terrain.trails);
  });

  it("knows On-Hold and Open, and doesn't guess an unknown status open", () => {
    const html = `FR.TerrainStatusFeed = {"Date":"2026-12-01T10:00:00-07:00","GroomingAreas":[],"Lifts":[
      {"Name":"A","Status":"Open"},{"Name":"B","Status":"On-Hold"},{"Name":"C","Status":"Unknown"},{"Name":"D","Status":1}]};`;
    expect(parseTerrainStatus(html).lifts.map((l) => l.status)).toEqual(["open", "hold", "closed", "open"]);
  });

  it("throws on a page without the feed, or one that says it failed", () => {
    expect(() => parseTerrainStatus("<html></html>")).toThrow(/no terrain status/);
    expect(() =>
      parseTerrainStatus(`FR.TerrainStatusFeed = {"GroomingAreas":[],"Lifts":[],"IsSuccessful":false};`),
    ).toThrow(/no terrain status/);
  });
});
