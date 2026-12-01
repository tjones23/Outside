import { describe, expect, it } from "vitest";
import { isTripChanging, listNames, planRoadNotifications } from "./road-notifications";
import { buildRoads, parseRoadIncidents, parsePlannedEvents, type RoadFeeds } from "./roads";
import type { SavedLocation } from "./types";

const VAIL = "88a22ba23468cf120025366ef40f004c9043546e";
const BEAVER_CREEK = "7017f6efbc9eec1b154159dc64b3c62edad86e57";
const WOLF_CREEK = "0509d7d69847b7f5da4850cc299a909099d5382f";

const saved = (name: string, resortId?: string): SavedLocation => ({ id: name, name, lat: 39.6, lon: -106.3, addedAt: 0, resortId });
const favorites = [saved("Vail", VAIL), saved("Beaver Creek", BEAVER_CREEK), saved("Home")];

/** A COtrip incident, as the feed has it. */
function incident(id: string, routeName: string, mile: number, extra: Record<string, unknown>) {
  return {
    geometry: { type: "Point", coordinates: [-105.9, 39.7] },
    properties: { id, routeName, marker: mile, direction: "west", travelerInformationMessage: "Between A and B (near Georgetown) at Mile Point 228.", ...extra },
  };
}

const CHAIN_LAW = incident("chain", "I-70W", 228, { category: "Weather Restriction", type: "Passenger Vehicle Chain Law Code 16" });
const TRACTION_LAW = incident("traction", "I-70W", 200, { category: "Weather Restriction", type: "Traction Law Code 15" });
const CRASH = incident("crash", "I-70W", 240, { category: "Crash", type: "2 Vehicle Crash" });
const WOLF_CREEK_CLOSED = incident("wolf", "US-160E", 168, { category: "Incident Closures", type: "Safety Closure" });

function roads(incidents: unknown[], extra: Partial<RoadFeeds> = {}) {
  return buildRoads({ segments: [], incidents: parseRoadIncidents({ features: incidents }), planned: [], travel: [], ...extra });
}

describe("planRoadNotifications", () => {
  it("only records a baseline on the first run", () => {
    const plan = planRoadNotifications({ roads: roads([CHAIN_LAW]), seen: null, enabled: true, locations: favorites });
    expect(plan).toEqual({ toShow: [], nextSeen: ["chain"] });
  });

  it("announces a new law once, naming every favorite it's on the way to", () => {
    const plan = planRoadNotifications({ roads: roads([CHAIN_LAW]), seen: [], enabled: true, locations: favorites });
    expect(plan.toShow).toEqual([{ id: "road:chain", title: "Chain law on I-70", body: "On the way to Vail and Beaver Creek · near Georgetown" }]);
    const again = planRoadNotifications({ roads: roads([CHAIN_LAW]), seen: plan.nextSeen, enabled: true, locations: favorites });
    expect(again.toShow).toEqual([]);
  });

  it("names a favorite by what you saved it as", () => {
    const plan = planRoadNotifications({
      roads: roads([TRACTION_LAW]),
      seen: [],
      enabled: true,
      locations: [saved("Our Vail trip", VAIL)],
    });
    expect(plan.toShow[0].body).toBe("On the way to Our Vail trip · near Georgetown");
  });

  it("leaves crashes, roadwork and planned closures on the page", () => {
    const tonight = parsePlannedEvents(
      {
        features: [
          {
            geometry: { type: "MultiPoint", coordinates: [[-105.4, 39.7]] },
            properties: {
              id: "floyd",
              routeName: "I-70E",
              startMarker: 244,
              endMarker: 247,
              category: "Construction",
              type: "Road Construction",
              travelerInformationMessage: "Road closed due to road construction.",
              laneImpacts: [{ direction: "east", laneCount: 2, closedLaneTypes: ["left lane", "right lane"] }],
              schedule: [{ startTime: "2026-12-04T04:00:00Z", endTime: "2026-12-04T12:00:00Z" }],
            },
          },
        ],
      },
      Date.parse("2026-12-03T22:00:00Z"),
    );
    const plan = planRoadNotifications({ roads: roads([CRASH], { planned: tonight }), seen: [], enabled: true, locations: favorites });
    expect(tonight[0].upcoming).toBe(true);
    expect(plan.toShow).toEqual([]);
    expect(plan.nextSeen).toEqual([]);
  });

  it("ignores laws on roads that aren't on a favorite's drive", () => {
    const plan = planRoadNotifications({ roads: roads([WOLF_CREEK_CLOSED]), seen: [], enabled: true, locations: favorites });
    expect(plan.toShow).toEqual([]);
    const withWolfCreek = planRoadNotifications({
      roads: roads([WOLF_CREEK_CLOSED]),
      seen: [],
      enabled: true,
      locations: [...favorites, saved("Wolf Creek", WOLF_CREEK)],
    });
    expect(withWolfCreek.toShow).toEqual([{ id: "road:wolf", title: "US 160 closed", body: "On the way to Wolf Creek · near Georgetown" }]);
  });

  it("keeps the seen set current with the switch off, so turning it on doesn't replay", () => {
    const off = planRoadNotifications({ roads: roads([CHAIN_LAW]), seen: [], enabled: false, locations: favorites });
    expect(off).toEqual({ toShow: [], nextSeen: ["chain"] });
  });

  it("forgets a law once it's lifted, so a new one there is announced", () => {
    const lifted = planRoadNotifications({ roads: roads([]), seen: ["chain"], enabled: true, locations: favorites });
    expect(lifted.nextSeen).toEqual([]);
  });

  it("remembers what a failed feed carried, so recovery doesn't re-announce it", () => {
    const outage = planRoadNotifications({
      roads: { ...roads([]), missing: ["incidents"] },
      seen: ["chain"],
      enabled: true,
      locations: favorites,
    });
    expect(outage).toEqual({ toShow: [], nextSeen: ["chain"] });
  });

  it("says nothing when the server has no COtrip key", () => {
    const plan = planRoadNotifications({ roads: { enabled: false, missing: [], resorts: {} }, seen: [], enabled: true, locations: favorites });
    expect(plan.toShow).toEqual([]);
  });
});

describe("helpers", () => {
  it("lists names the way a person would", () => {
    expect(listNames(["Vail"])).toBe("Vail");
    expect(listNames(["Vail", "Beaver Creek"])).toBe("Vail and Beaver Creek");
    expect(listNames(["Vail", "Beaver Creek", "Copper"])).toBe("Vail, Beaver Creek and Copper");
  });

  it("counts closures, chain and traction laws as trip-changing, and nothing that hasn't started", () => {
    const [law] = parseRoadIncidents({ features: [TRACTION_LAW] });
    expect(isTripChanging(law)).toBe(true);
    expect(isTripChanging({ ...law, upcoming: true })).toBe(false);
    const [crash] = parseRoadIncidents({ features: [CRASH] });
    expect(isTripChanging(crash)).toBe(false);
  });
});
