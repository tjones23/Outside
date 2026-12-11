import { existsSync, readFileSync } from "node:fs";
import type { Feature, FeatureCollection, Geometry } from "geojson";
import { describe, expect, it } from "vitest";
import { fixture } from "./__fixtures__/load";
import { parseTerrainStatus } from "./conditions-vail";
import { CONDITIONS_SITES, type TerrainStatus } from "./resort-conditions";
import { baseKey, hasTrailMap, nameKey, statusMap, TRAIL_MAP_RESORTS, trailMapSite, type TrailMapProps } from "./trail-map";

const KEYSTONE = "7d855b81e131f7cb7bdbc7b55e47a18d3ccb5e67";

const line = (props: TrailMapProps): Feature<Geometry, TrailMapProps> => ({
  type: "Feature",
  geometry: { type: "LineString", coordinates: [[0, 0], [1, 1]] },
  properties: props,
});
const run = (name: string | null, difficulty: string | null = "intermediate") => line({ kind: "run", name, difficulty });
const lift = (name: string) => line({ kind: "lift", name, difficulty: null });
const shapes = (...features: Feature<Geometry, TrailMapProps>[]): FeatureCollection<Geometry, TrailMapProps> => ({
  type: "FeatureCollection",
  features,
});
const terrain = (t: Partial<TerrainStatus>): TerrainStatus => ({ asOf: null, lifts: [], trails: [], reported: null, ...t });
const trail = (name: string, open: boolean, extra: Partial<TerrainStatus["trails"][number]> = {}) => ({
  name,
  area: "",
  difficulty: "blue" as const,
  open,
  groomed: false,
  ...extra,
});

describe("name keys", () => {
  it("ignore case, punctuation and how '&' is written", () => {
    expect(nameKey("Murphy's Mine")).toBe(nameKey("murphys mine"));
    expect(nameKey("H&H Mine")).toBe(nameKey("H and H Mine"));
  });

  it("loosen to drop sections, a leading 'the', a trailing 'road' and a lift's number", () => {
    expect(baseKey("Go Devil - Upper")).toBe("godevil");
    expect(baseKey("Lower Go Devil")).toBe("godevil");
    expect(baseKey("Two Sled Road")).toBe(baseKey("Two Sled"));
    expect(baseKey("The Glades")).toBe(baseKey("Glades"));
    expect(baseKey("Double Barrel 2")).toBe("doublebarrel");
    expect(baseKey("A-51")).toBe("a51");
  });

  it("drop accents", () => {
    expect(nameKey("Déjà Vu")).toBe(nameKey("Deja Vu"));
    expect(nameKey("Cady's Café")).toBe(nameKey("Cady's Cafe"));
  });

  it("loosen to drop parenthesized sections and dangling dashes", () => {
    expect(baseKey("Bittersweet (U)")).toBe("bittersweet");
    expect(baseKey("Double Cabin (Upper)")).toBe("doublecabin");
    expect(baseKey("Telluride Trail – Lower (below Easy Out)")).toBe(baseKey("Telluride Trail"));
  });

  it("loosen lift names to drop 'Lift', 'Chair' and the resort's lift numbers", () => {
    // Vail's report against OpenStreetMap's names.
    expect(baseKey("Earl's Express #38")).toBe(baseKey("Earl's Express Lift"));
    expect(baseKey("Centennial Express: Chair 6")).toBe(baseKey("Centennial Express Lift"));
    expect(baseKey("Morningside")).toBe(baseKey("Morningside Lift"));
    expect(baseKey("Treasure Stoke Chairlift")).toBe(baseKey("Treasure Stoke"));
    // A run with "Lift" inside its name keeps it.
    expect(baseKey("A Lift Line")).toBe("aliftline");
  });
});

describe("statusMap", () => {
  it("colors runs by the report, and leaves runs it doesn't name unlisted", () => {
    const { features, unmatched } = statusMap(
      "any",
      shapes(run("Frenchman"), run("Wildfire"), run("Nameless Way"), run(null)),
      terrain({ trails: [trail("Frenchman", true, { groomed: true, difficulty: "black" }), trail("Wildfire", false), trail("Gone", true)] }),
      "light",
    );
    expect(features.features.map((f) => f.properties.status)).toEqual(["open", "closed", "unlisted", "unlisted"]);
    expect(features.features[0].properties).toMatchObject({ difficulty: "black", groomed: true, color: "#111111" });
    // Without the resort's word, OpenStreetMap's difficulty decides the color.
    expect(features.features[2].properties.difficulty).toBe("blue");
    expect(unmatched).toEqual(["Gone"]);
  });

  it("opens a whole run when any section the report splits it into is open", () => {
    const { features, unmatched } = statusMap(
      "any",
      shapes(run("Go Devil")),
      terrain({ trails: [trail("Go Devil - Upper", false), trail("Go Devil - Lower", true)] }),
      "light",
    );
    expect(features.features[0].properties.status).toBe("open");
    expect(unmatched).toEqual([]);
  });

  it("gives lifts their status, a hold included", () => {
    const status = (s: "open" | "hold" | "closed") => ({ name: "", status: s, type: null, area: null, hours: null, waitMinutes: null });
    const { features } = statusMap(
      "any",
      shapes(lift("Peru Express"), lift("River Run Gondola"), lift("Double Barrel")),
      terrain({
        lifts: [
          { ...status("open"), name: "Peru Express" },
          { ...status("hold"), name: "River Run Gondola" },
          { ...status("closed"), name: "Double Barrel 1" },
        ],
      }),
      "dark",
    );
    expect(features.features.map((f) => f.properties.status)).toEqual(["open", "hold", "closed"]);
  });

  it("uses a resort's aliases for spellings no key reconciles", () => {
    const { features, unmatched } = statusMap(KEYSTONE, shapes(run("Jackwhacker")), terrain({ trails: [trail("Jackwacker", true)] }), "light");
    expect(features.features[0].properties.status).toBe("open");
    expect(unmatched).toEqual([]);
  });
});

describe("Keystone's built trail map", () => {
  it("is listed, and matches nearly every trail in its report", () => {
    expect(TRAIL_MAP_RESORTS).toContain(KEYSTONE);
    expect(hasTrailMap(KEYSTONE)).toBe(true);
    const map = JSON.parse(readFileSync(`public/trail-maps/${KEYSTONE}.json`, "utf8"));
    const report = parseTerrainStatus(fixture("keystone-terrain.html"));
    const { unmatched } = statusMap(KEYSTONE, map, report, "light");
    expect(unmatched.length / report.trails.length).toBeLessThan(0.1);
  });
});

describe("every resort's trail map", () => {
  it("exists for each resort with a conditions report, with its shapes built", () => {
    for (const site of CONDITIONS_SITES) {
      expect(hasTrailMap(site.resortId), site.name).toBe(true);
      expect(existsSync(`public/trail-maps/${site.resortId}.json`), site.name).toBe(true);
    }
  });

  it("labels peaks and sets a view", () => {
    for (const id of TRAIL_MAP_RESORTS) {
      const { peaks, view } = trailMapSite(id);
      expect(peaks?.length, id).toBeGreaterThan(0);
      expect(view, id).toBeDefined();
    }
  });
});
