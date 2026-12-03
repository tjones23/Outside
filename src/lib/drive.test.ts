import { describe, expect, it } from "vitest";
import { jsonFixture } from "./__fixtures__/load";
import { buildDrive, EDGES, RESORT_TOWN, TOWNS } from "./drive";
import {
  parseDestinations,
  parsePlannedEvents,
  parseRoadConditions,
  parseRoadIncidents,
  RESORT_ACCESS,
  type RoadFeeds,
  type RoadIssue,
} from "./roads";

const TELLURIDE = "c036edc54d4fe7d4c6f93de5b9f3dcaff34a5a64";
const ASPEN_MOUNTAIN = "2a2d5ad1138c3aac0abe644e073bee96589412d4";
const VAIL_RESORT = "88a22ba23468cf120025366ef40f004c9043546e";
const CUCHARA = "c926104036fbc68ab48437c3df843c92650ab967";

const WINTER = Date.parse("2026-12-03T15:00:00Z");
const SUMMER = Date.parse("2026-07-15T15:00:00Z");
const IN_VAIL: [number, number] = [39.6, -106.4];

const EMPTY: RoadFeeds = { segments: [], incidents: [], planned: [], travel: [] };

function closure(route: string, fromMile: number, toMile: number, title: string): RoadIssue {
  return {
    id: title,
    kind: "closure",
    level: "closed",
    route,
    fromMile,
    toMile,
    title,
    where: null,
    message: "",
    startsAt: null,
    endsAt: null,
    upcoming: false,
    at: null,
  };
}

const stops = (plan: ReturnType<typeof buildDrive>) => plan.legs.map((l) => `${l.from} → ${l.to}`);

describe("the graph", () => {
  it("joins only towns it knows", () => {
    for (const e of EDGES) {
      expect(TOWNS[e.a], e.a).toBeDefined();
      expect(TOWNS[e.b], e.b).toBeDefined();
    }
  });

  it("covers every Colorado resort with a drive but Cuchara", () => {
    const missing = Object.keys(RESORT_ACCESS).filter((id) => !RESORT_TOWN[id]);
    expect(missing).toEqual([CUCHARA]);
  });

  it("reaches every resort from its usual start", () => {
    for (const [id, place] of Object.entries(RESORT_TOWN)) {
      const plan = buildDrive(id, null, EMPTY, SUMMER);
      expect(plan.covered, id).toBe(true);
      expect(plan.start, id).toBe(TOWNS[place.from].name);
    }
  });
});

describe("buildDrive", () => {
  it("drives Vail → Montrose → Telluride from Vail", () => {
    const plan = buildDrive(TELLURIDE, IN_VAIL, EMPTY, WINTER);
    expect(plan.fromYou).toBe(true);
    expect(plan.start).toBe("Vail");
    expect(stops(plan)).toEqual(["Vail → Montrose", "Montrose → Telluride"]);
    expect(plan.legs[0].roads).toBe("I-70 · US 50");
    expect(plan.legs[1].roads).toBe("US 550 · CO 62 · CO 145");
    expect(plan.totalMinutes).toBe(plan.legs[0].minutes + plan.legs[1].minutes);
  });

  it("drives Vail → Glenwood Springs → Aspen in winter, when Independence Pass is shut", () => {
    const plan = buildDrive(ASPEN_MOUNTAIN, IN_VAIL, EMPTY, WINTER);
    expect(stops(plan)).toEqual(["Vail → Glenwood Springs", "Glenwood Springs → Aspen"]);
    expect(plan.detour).toBeNull();
  });

  it("goes over Independence Pass in summer when Glenwood Canyon is closed", () => {
    const feeds = { ...EMPTY, incidents: [closure("I 70", 120, 130, "I-70 closed")] };
    const plan = buildDrive(ASPEN_MOUNTAIN, IN_VAIL, feeds, SUMMER);
    expect(stops(plan).at(-1)).toBe("Leadville → Aspen");
    expect(plan.detour).toMatch(/I-70 closed between Avon and Glenwood Springs/);
  });

  it("keeps a closed stretch, marked, when there's no way round", () => {
    const feeds = { ...EMPTY, incidents: [closure("I 70", 120, 130, "I-70 closed")] };
    const plan = buildDrive(ASPEN_MOUNTAIN, IN_VAIL, feeds, WINTER);
    expect(plan.legs[0].closed).toBe("I-70 closed");
    expect(plan.legs[0].level).toBe("closed");
  });

  it("ignores a closure in the other direction", () => {
    // Mile points fall going west from Vail; an eastbound closure isn't in the way.
    const feeds = { ...EMPTY, incidents: [closure("I 70", 120, 130, "I-70 closed eastbound")] };
    const plan = buildDrive(ASPEN_MOUNTAIN, IN_VAIL, feeds, WINTER);
    expect(plan.legs[0].closed).toBeNull();
  });

  it("starts from the resort's usual town when you're far from the mountains", () => {
    const plan = buildDrive(TELLURIDE, [40.7, -74], EMPTY, WINTER);
    expect(plan.fromYou).toBe(false);
    expect(plan.start).toBe("Denver");
  });

  it("has nothing to drive when you're there", () => {
    const plan = buildDrive(VAIL_RESORT, [39.64, -106.37], EMPTY, WINTER);
    expect(plan.legs).toEqual([]);
  });

  it("keeps Cuchara's single drive", () => {
    const plan = buildDrive(CUCHARA, null, EMPTY, WINTER);
    expect(plan.covered).toBe(true);
    expect(plan.start).toBe("Walsenburg");
    expect(plan.legs).toHaveLength(1);
  });

  it("isn't covered for a resort outside Colorado", () => {
    expect(buildDrive("0".repeat(40), null, EMPTY, WINTER).covered).toBe(false);
  });
});

describe("buildDrive with COtrip's feeds", () => {
  const COTRIP = jsonFixture("cotrip.json") as Record<"roadConditions" | "incidents" | "plannedEvents" | "destinations", unknown>;
  const AT = Date.parse("2026-12-01T15:35:00Z");
  const feeds: RoadFeeds = {
    segments: parseRoadConditions(COTRIP.roadConditions),
    incidents: parseRoadIncidents(COTRIP.incidents),
    planned: parsePlannedEvents(COTRIP.plannedEvents, AT),
    travel: parseDestinations(COTRIP.destinations),
  };

  it("uses CDOT's measured time from Denver to Vail", () => {
    const plan = buildDrive(ASPEN_MOUNTAIN, [39.7, -105.2], feeds, AT);
    expect(plan.legs[0].from).toBe("Denver");
    expect(plan.legs[0].to).toBe("Vail");
    const measured = feeds.travel!.find((t) => t.name === "070W260 DEN/C-470 (VMS) to Vail");
    if (measured) {
      expect(plan.legs[0].live).toBe(true);
      expect(plan.legs[0].minutes).toBe(Math.round(measured.seconds / 60));
    }
  });

  it("lists the stretches along each leg in driving order, with points to match alerts", () => {
    const plan = buildDrive(ASPEN_MOUNTAIN, IN_VAIL, feeds, AT);
    const roaringFork = plan.legs[1];
    expect(roaringFork.segments.map((s) => s.name)).toEqual(["Basalt-Glenwood Springs", "Aspen-Basalt"]);
    expect(roaringFork.points).toContainEqual(TOWNS.glenwood.at);
    expect(roaringFork.points).toContainEqual(TOWNS.aspen.at);
  });
});
