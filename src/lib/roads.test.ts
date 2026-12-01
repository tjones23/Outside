import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { jsonFixture } from "./__fixtures__/load";
import {
  buildResortRoads,
  buildRoadMap,
  buildRoads,
  linePaths,
  pointsOf,
  simplify,
  classify,
  cleanMessage,
  closedDirections,
  conditionWords,
  cotripUrl,
  nextOffset,
  onLegs,
  parseDestinations,
  parseRoadIncidents,
  parsePlannedEvents,
  parseRoadConditions,
  placeOf,
  RESORT_ACCESS,
  routeKey,
  type RoadFeeds,
} from "./roads";

/**
 * A trimmed copy of the four COtrip feeds as they were at 15:35 UTC on
 * 1 Dec 2026: a traction law on Loveland Pass, icy spots on CO 9 south of
 * Frisco, Independence Pass closed for the season, and overnight I-70
 * closures at Floyd Hill scheduled for later that week.
 */
const COTRIP = jsonFixture("cotrip.json") as Record<"roadConditions" | "incidents" | "plannedEvents" | "destinations", unknown>;
const AT = Date.parse("2026-12-01T15:35:00Z");

const ID = {
  arapahoeBasin: "1e281ff389476a82150ad7ef7be5f1ea48edd5e5",
  breckenridge: "e1eb4ed2f10fc217647fa66ff48d640814d0c4f7",
  vail: "88a22ba23468cf120025366ef40f004c9043546e",
  aspen: "2a2d5ad1138c3aac0abe644e073bee96589412d4",
};

function feeds(now = AT): RoadFeeds {
  return {
    segments: parseRoadConditions(COTRIP.roadConditions),
    incidents: parseRoadIncidents(COTRIP.incidents),
    planned: parsePlannedEvents(COTRIP.plannedEvents, now),
    travel: parseDestinations(COTRIP.destinations),
  };
}

describe("routes", () => {
  it("gives every spelling of a route one key", () => {
    expect(routeKey("I-70")).toBe("I 70");
    expect(routeKey("I-70E")).toBe("I 70");
    expect(routeKey("US 24A")).toBe("US 24");
    expect(routeKey("US-6E")).toBe("US 6");
    expect(routeKey("CO-82E")).toBe("CO 82");
    expect(routeKey("SH 9")).toBe("CO 9");
    expect(routeKey("Forest Service Road 209")).toBeNull();
  });

  it("matches an incident to a leg with a little leeway at the ends, on the same route only", () => {
    const legs = [{ route: "I-70", from: 259.8, to: 205 }];
    expect(onLegs(legs, "I 70", 244, 247)).toBe(true);
    expect(onLegs(legs, "I 70", 260, 260)).toBe(true);
    expect(onLegs(legs, "I 70", 262, 262)).toBe(false);
    expect(onLegs(legs, "US 6", 244, 247)).toBe(false);
    expect(onLegs(legs, "I 70", null, null)).toBe(false);
  });
});

describe("paging", () => {
  it("puts the key and offset in the query", () => {
    expect(cotripUrl("incidents", "K E Y")).toBe("https://data.cotrip.org/api/v1/incidents?apiKey=K+E+Y");
    expect(cotripUrl("roadConditions", "k", "abc==")).toBe("https://data.cotrip.org/api/v1/roadConditions?apiKey=k&offset=abc%3D%3D");
  });

  it("reads COtrip's Python-quoted next-offset header and stops at None", () => {
    expect(nextOffset("b'Cn0Sd2oQ=='")).toBe("Cn0Sd2oQ==");
    expect(nextOffset("None")).toBeNull();
    expect(nextOffset(null)).toBeNull();
    expect(nextOffset("b''")).toBeNull();
  });
});

describe("road conditions", () => {
  const segments = parseRoadConditions(COTRIP.roadConditions);

  it("turns CDOT's coded descriptions into words", () => {
    expect(conditionWords("3 - dry")).toEqual(["Dry"]);
    expect(conditionWords("9-11 icy spots, snow packed spots")).toEqual(["Icy spots", "Snow packed spots"]);
    expect(conditionWords("seasonal closure")).toEqual(["Seasonal closure"]);
  });

  it("keeps operator reports, drops the attached forecast text, and rates each stretch", () => {
    const vailPass = segments.find((s) => s.name === "Vail Pass-Copper Mtn")!;
    expect(vailPass).toMatchObject({ route: "I 70", conditions: ["Dry"], level: "clear" });
    expect(vailPass.fromMile).toBeCloseTo(188.3, 1);
    expect(vailPass.toMile).toBeCloseTo(194.3, 1);
    expect(segments.find((s) => s.name === "Hoosier Pass - Frisco")).toMatchObject({ conditions: ["Icy spots"], level: "caution" });
    expect(segments.find((s) => s.name === "Independence Pass")).toMatchObject({ level: "closed" });
  });
});

describe("incidents and events", () => {
  const incidents = parseRoadIncidents(COTRIP.incidents);

  it("reads a traction law with its mile range", () => {
    const traction = incidents.find((i) => i.kind === "traction law")!;
    expect(traction).toMatchObject({ level: "traction", route: "US 6", fromMile: 220, toMile: 229, title: "Traction law on US 6" });
    expect(traction.where).toBe("1 to 10 miles east of the Keystone area");
  });

  it("reads a two-way closure without a direction", () => {
    const closures = incidents.filter((i) => i.route === "US 160" && i.kind === "closure");
    expect(closures).toHaveLength(1);
    expect(closures[0]).toMatchObject({ level: "closed", title: "US 160 closed", fromMile: 121.2, toMile: 127 });
  });

  it("reads one-lane-at-a-time maintenance as a delay, not a closure", () => {
    const flagging = incidents.find((i) => i.route === "US 160" && i.fromMile === 2.2)!;
    expect(flagging).toMatchObject({ level: "caution", title: "Alternating traffic on US 160" });
  });

  it("leaves out a standing oversize-load ban", () => {
    expect(incidents.some((i) => i.route === "US 160" && i.fromMile === 145)).toBe(false);
  });

  it("names chain laws by who they apply to", () => {
    const law = (type: string) => classify({ category: "Weather Restriction", type, routeName: "I-70W" });
    expect(law("Passenger Vehicle Chain Law Code 16")).toMatchObject({ level: "chains", title: "Chain law on I-70" });
    expect(law("Commercial Chain Law Code 18")).toMatchObject({ level: "caution", title: "Commercial chain law on I-70" });
    expect(law("Traction Law Code 15")).toMatchObject({ level: "traction" });
  });

  it("counts a side as closed when every through lane on it is", () => {
    expect(
      closedDirections([
        { direction: "east", laneCount: 2, closedLaneTypes: ["left lane", "right lane"] },
        { direction: "west", laneCount: 2, closedLaneTypes: [] },
      ]),
    ).toEqual(["east"]);
    expect(closedDirections([{ direction: "east", laneCount: 3, closedLaneTypes: ["right lane", "right shoulder"] }])).toEqual([]);
    expect(closedDirections([{ direction: "west", laneCount: 1, closedLaneTypes: ["through lanes"] }])).toEqual(["west"]);
  });

  it("leaves out shoulder-only work", () => {
    expect(
      classify({
        category: "Construction",
        type: "Guardrail",
        routeName: "I-70W",
        laneImpacts: [{ direction: "west", laneCount: 2, closedLaneTypes: ["right shoulder"] }],
      }),
    ).toBeNull();
  });

  it("shows a planned closure the day before it starts, and while it's on", () => {
    const floydHill = (now: number) => parsePlannedEvents(COTRIP.plannedEvents, now).filter((e) => e.route === "I 70" && e.kind === "closure");
    expect(floydHill(AT)).toEqual([]);
    const evening = floydHill(Date.parse("2026-12-03T22:00:00Z"));
    expect(evening).toHaveLength(1);
    expect(evening[0]).toMatchObject({ upcoming: true, title: "I-70 closed eastbound", startsAt: "2026-12-04T04:00:00.000Z" });
    // During the first night: that one's on, and the second night's is now within a day.
    const overnight = floydHill(Date.parse("2026-12-04T05:00:00Z"));
    expect(overnight.find((e) => !e.upcoming)).toMatchObject({ endsAt: "2026-12-04T12:00:00.000Z" });
    expect(overnight.find((e) => e.upcoming)).toMatchObject({ startsAt: "2026-12-05T04:00:00.000Z" });
  });

  it("reads a seasonal closure as on now", () => {
    const pass = parsePlannedEvents(COTRIP.plannedEvents, AT).find((e) => e.route === "CO 82")!;
    expect(pass).toMatchObject({ level: "closed", title: "CO 82 closed for the season", upcoming: false });
  });

  it("turns CDOT's stray <br/> into a line break and drops other tags", () => {
    expect(cleanMessage("Alternating traffic. Comment: x<br/>Between A and B. <b>Delays</b>")).toBe(
      "Alternating traffic. Comment: x\nBetween A and B. Delays",
    );
    expect(cleanMessage("No tags here.")).toBe("No tags here.");
  });

  it("takes the first short parenthetical as the place", () => {
    expect(placeOf("Between Exit 243 and Exit 248 (near Floyd Hill) from Mile Point 244")).toBe("near Floyd Hill");
    expect(placeOf("No place here.")).toBeNull();
  });
});

describe("travel times", () => {
  it("works out the average speed from the mile points", () => {
    const vail = parseDestinations(COTRIP.destinations).find((t) => t.name === "070W260 DEN/C-470 (VMS) to Vail")!;
    expect(vail.miles).toBeCloseTo(83, 5);
    expect(vail.seconds).toBeGreaterThan(0);
  });
});

describe("a resort's drive", () => {
  const roads = buildRoads(feeds()).resorts;

  it("lists the stretches in driving order, not the next one over", () => {
    const vail = roads[ID.vail];
    expect(vail.segments.map((s) => s.name)).toEqual([
      "Genesee-C470",
      "Idaho Springs-Genesee",
      "Georgetown-Idaho Springs",
      "Eisenhower/Johnson tunnels-Georgetown",
      "Silverthorne-Eisenhower/Johnson tunnels",
      "Copper Mtn-Silverthorne",
      "Vail Pass-Copper Mtn",
      "Vail-Vail Pass",
    ]);
    expect(vail).toMatchObject({ origin: "Denver", level: "clear", headline: "Roads dry" });
    expect(vail.travel.map((t) => t.label)).toEqual(["C-470 → Vail", "Vail → C-470"]);
  });

  it("flags icy spots on the last stretch to Breckenridge", () => {
    expect(roads[ID.breckenridge]).toMatchObject({ level: "caution", headline: "Icy spots on CO 9", notable: true });
  });

  it("keeps a stalled car or a lane closed for work off the row, but in the sheet", () => {
    const stalled = buildResortRoads(
      { origin: "Denver", legs: [{ route: "I-70", from: 259.8, to: 176 }], travel: [] },
      {
        segments: [],
        incidents: parseRoadIncidents({
          features: [{ properties: { id: "x", category: "Traffic", type: "Disabled Vehicle", routeName: "I-70E", marker: 230, direction: "east" } }],
        }),
        planned: [],
        travel: [],
      },
    );
    expect(stalled).toMatchObject({ level: "caution", notable: false, headline: "Disabled vehicle on I-70 eastbound" });
  });

  it("leaves 'dry' out of a stretch's problem", () => {
    const windy = buildResortRoads(
      { origin: "Denver", legs: [{ route: "US 285", from: 250.1, to: 199 }], travel: [] },
      {
        segments: [{ id: "412", route: "US 285", name: "Grant-Bailey-Pine Jct", fromMile: 213.1, toMile: 229, conditions: ["Dry", "High wind"], level: "caution", paths: [] }],
        incidents: [],
        planned: [],
        travel: [],
      },
    );
    expect(windy.headline).toBe("High wind on US 285");
  });

  it("doesn't put Loveland Pass's traction law on the road to A-Basin, which stops short of it", () => {
    expect(roads[ID.arapahoeBasin].issues.some((i) => i.kind === "traction law")).toBe(false);
    const overThePass = buildResortRoads({ origin: "Denver", legs: [{ route: "US 6", from: 208.7, to: 229.9 }], travel: [] }, feeds());
    expect(overThePass).toMatchObject({ level: "traction", headline: "Traction law on US 6" });
  });

  it("doesn't count Independence Pass, closed for the winter, as the way to Aspen", () => {
    expect(roads[ID.aspen].segments.map((s) => s.name)).not.toContain("Independence Pass");
    expect(roads[ID.aspen].level).toBe("clear");
  });

  it("puts tonight's closure on the Vail drive without changing its status", () => {
    const vail = buildRoads(feeds(Date.parse("2026-12-03T22:00:00Z"))).resorts[ID.vail];
    expect(vail.issues.at(-1)).toMatchObject({ upcoming: true, title: "I-70 closed eastbound", where: "near Floyd Hill" });
    expect(vail.level).not.toBe("closed");
    expect(vail.headline).not.toMatch(/^I-70 closed/);
  });

  it("calls a slow travel time out", () => {
    const slow = buildResortRoads(
      { origin: "Denver", legs: [], travel: [{ label: "C-470 → Vail", name: "x" }] },
      { segments: [], incidents: [], planned: [], travel: [{ name: "x", seconds: 3 * 3600, miles: 83 }] },
    );
    expect(slow.travel[0]).toEqual({ label: "C-470 → Vail", minutes: 180, mph: 28, slow: true });
    expect(slow).toMatchObject({ level: "caution", headline: "Slow traffic, C-470 → Vail" });
  });

  it("says which feeds were missing and still shows the rest", () => {
    const data = buildRoads({ ...feeds(), incidents: null });
    expect(data.missing).toEqual(["incidents"]);
    expect(data.resorts[ID.breckenridge].level).toBe("caution");
  });
});

describe("the drives", () => {
  it("only names resorts that are in the resort list, all in Colorado", () => {
    const { resorts } = JSON.parse(readFileSync("public/resorts.json", "utf8")) as { resorts: { id: string; states: string[] }[] };
    const byId = new Map(resorts.map((r) => [r.id, r]));
    for (const id of Object.keys(RESORT_ACCESS)) {
      expect(byId.get(id)?.states, id).toContain("CO");
    }
  });

  it("only names travel-time routes COtrip publishes", () => {
    const published = new Set(parseDestinations(COTRIP.destinations).map((t) => t.name));
    for (const access of Object.values(RESORT_ACCESS)) {
      for (const t of access.travel) expect(published, t.name).toContain(t.name);
    }
  });
});

describe("geometry", () => {
  it("drops points within the tolerance of a straight line and keeps the bends", () => {
    const straight: [number, number][] = [
      [39, -106],
      [39.00001, -105.99],
      [39, -105.98],
    ];
    expect(simplify(straight)).toEqual([
      [39, -106],
      [39, -105.98],
    ]);
    const bend: [number, number][] = [
      [39, -106],
      [39.01, -105.99],
      [39, -105.98],
    ];
    expect(simplify(bend)).toEqual(bend);
  });

  it("flips GeoJSON's lng,lat, rounds, and drops COtrip's stray 0,0 ends", () => {
    expect(
      linePaths({
        type: "LineString",
        coordinates: [
          [-106.1116151, 39.5785612],
          [-106.2, 39.6],
          [0, 0],
        ],
      }),
    ).toEqual([
      [
        [39.57856, -106.11162],
        [39.6, -106.2],
      ],
    ]);
    expect(linePaths({ type: "LineString", coordinates: [[0, 0]] })).toEqual([]);
    expect(pointsOf({ type: "MultiPoint", coordinates: [[-105.5, 39.7], [-105.4, 39.71]] })).toEqual([
      [39.7, -105.5],
      [39.71, -105.4],
    ]);
    expect(pointsOf(null)).toEqual([]);
  });

  it("puts each incident where COtrip says it is", () => {
    const traction = parseRoadIncidents(COTRIP.incidents).find((i) => i.kind === "traction law")!;
    expect(traction.at).not.toBeNull();
    const [lat, lng] = traction.at!;
    // Loveland Pass.
    expect(lat).toBeCloseTo(39.66, 1);
    expect(lng).toBeCloseTo(-105.88, 1);
  });
});

describe("the map layer", () => {
  const segment = (id: string, from: number, to: number, conditions = ["Dry"]) => ({
    id,
    route: "US 6",
    name: id,
    fromMile: from,
    toMile: to,
    conditions,
    level: conditions.includes("Dry") ? ("clear" as const) : ("caution" as const),
    paths: [
      [
        [39.6, -105.9],
        [39.7, -105.8],
      ] as [number, number][],
    ],
  });

  it("colors the stretch a chain or traction law covers, and only that one", () => {
    const map = buildRoadMap({
      ...feeds(),
      segments: [segment("Silverthorne to Arapahoe Basin", 208.7, 219.9), segment("Loveland Pass", 219.9, 229.9)],
    });
    expect(map.segments.find((s) => s.name === "Loveland Pass")).toMatchObject({ level: "traction", laws: ["Traction law on US 6"] });
    expect(map.segments.find((s) => s.name === "Silverthorne to Arapahoe Basin")).toMatchObject({ level: "clear", laws: [] });
  });

  it("keeps the worse of a stretch's own report and a law", () => {
    const icy = buildRoadMap({ ...feeds(), segments: [segment("Loveland Pass", 219.9, 229.9, ["Icy spots"])] });
    expect(icy.segments[0]).toMatchObject({ level: "traction", conditions: ["Icy spots"] });
    const closed = buildRoadMap({
      ...feeds(),
      segments: [{ ...segment("Loveland Pass", 219.9, 229.9, ["Seasonal closure"]), level: "closed" as const }],
    });
    expect(closed.segments[0].level).toBe("closed");
  });

  it("leaves out stretches with no line and issues with no place", () => {
    const map = buildRoadMap({ ...feeds(), segments: [{ ...segment("Nowhere", 1, 2), paths: [] }] });
    expect(map.segments).toEqual([]);
    expect(map.issues.every((i) => i.at !== null)).toBe(true);
    expect(map.issues.length).toBeGreaterThan(0);
  });

  it("draws closures over lesser incidents", () => {
    const map = buildRoadMap(feeds());
    const levels = map.issues.filter((i) => !i.upcoming).map((i) => i.level);
    expect(levels.at(-1)).toBe("closed");
  });
});
