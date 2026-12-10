/**
 * A resort's trail map: its runs and lifts as OpenStreetMap draws them
 * (`public/trail-maps/<id>.json`, from `npm run build:trail-maps`), each
 * matched by name to the resort's own lift and trail status.
 *
 * Names rarely agree letter for letter ("Murphy's Mine" against "Murphys
 * Mine", "Go Devil - Upper" against one "Go Devil"), so both sides are
 * reduced to a key before matching, and a resort's report that splits a run
 * into sections lights the whole run when any section is open.
 */
import type { Feature, FeatureCollection, Geometry } from "geojson";
import type { Difficulty, LiftStatus, TerrainStatus } from "./resort-conditions";

export interface TrailMapSite {
  /**
   * Report name → OpenStreetMap name, for spellings no key reconciles. Keys
   * are compared as `nameKey`s, so only the letters matter.
   */
  aliases?: Record<string, string>;
  /** The resort's mountains, labeled on the map. `at` is [lon, lat], near each summit. */
  peaks?: { name: string; at: [number, number] }[];
  /**
   * How the map first looks at the resort: the compass direction the view
   * faces (from the base area, as the resort's own trail map is drawn) and
   * the tilt. Omitted: north up, flat.
   */
  view?: { bearing: number; pitch: number };
}

/** By OpenSkiMap ski area id (the resort ids in `public/resorts.json`): the resorts with a built trail map. */
const TRAIL_MAPS: Record<string, TrailMapSite> = {
  // Keystone
  "7d855b81e131f7cb7bdbc7b55e47a18d3ccb5e67": {
    aliases: { Jackwacker: "Jackwhacker" },
    // Summits at the tops of their lifts: Summit Express, Santiago Express, Outback Express.
    peaks: [
      { name: "Dercum Mountain", at: [-105.9408, 39.5793] },
      { name: "North Peak", at: [-105.9352, 39.5597] },
      { name: "The Outback", at: [-105.9203, 39.5450] },
    ],
    // From River Run and the Mountain House lots, looking south up Dercum.
    view: { bearing: 180, pitch: 50 },
  },
};

export const TRAIL_MAP_RESORTS: readonly string[] = Object.keys(TRAIL_MAPS);

export const hasTrailMap = (resortId: string) => Object.hasOwn(TRAIL_MAPS, resortId);

export const trailMapSite = (resortId: string): TrailMapSite => TRAIL_MAPS[resortId] ?? {};

export const trailMapUrl = (resortId: string) => `/trail-maps/${resortId}.json`;

/** A run or lift as stored in a built trail map. `difficulty` is OpenSkiMap's word for a run. */
export interface TrailMapProps {
  kind: "run" | "lift";
  name: string | null;
  difficulty: string | null;
}

export type MapStatus = "open" | "hold" | "closed" | "unlisted";

/** A run or lift ready to draw. */
export interface StatusProps {
  kind: "run" | "lift";
  name: string | null;
  status: MapStatus;
  difficulty: Difficulty;
  groomed: boolean;
  /** Line color: the trail sign's for a run, a neutral for a lift. */
  color: string;
}

export interface StatusMap {
  features: FeatureCollection<Geometry, StatusProps>;
  /** Trails in the resort's report that no run on the map matched. */
  unmatched: string[];
}

/** Lowercased letters and digits only; "&" read as "and". */
export function nameKey(name: string): string {
  return name
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/['’`]/g, "")
    .replace(/[^a-z0-9]+/g, "");
}

const SECTION_WORDS = /\b(upper|lower|middle|mid|top|bottom)\b/gi;

/**
 * A looser key, for a second try: section words, a leading "the", a trailing
 * "road" or "trail" and a lift's trailing number dropped. "Go Devil - Upper"
 * and "Lower Go Devil" → "godevil"; "Two Sled Road" → "twosled"; "Double
 * Barrel 2" → "doublebarrel".
 */
export function baseKey(name: string): string {
  const loose = name
    .replace(SECTION_WORDS, " ")
    .replace(/^\s*the\s+/i, "")
    .replace(/\s+(road|rd|trail)\s*$/i, "")
    .replace(/\s+\d\s*$/, "");
  return nameKey(loose) || nameKey(name);
}

/** OpenSkiMap's North American difficulty words → the trail sign. */
const OSM_DIFFICULTY: Record<string, Difficulty> = {
  novice: "green",
  easy: "green",
  intermediate: "blue",
  advanced: "black",
  expert: "double-black",
  extreme: "double-black",
  freeride: "double-black",
};

/** The signs' colors. Blacks are drawn near-black, lightened in the dark theme so they show. */
export function difficultyColor(d: Difficulty, theme: "light" | "dark"): string {
  switch (d) {
    case "green":
      return "#2f9e44";
    case "blue":
      return "#1c7ed6";
    case "park":
      return "#f08c00";
    case "black":
    case "blue-black":
    case "double-black":
      return theme === "dark" ? "#e9ecef" : "#111111";
    default:
      return "#868e96";
  }
}

interface Reported {
  open: boolean;
  hold?: boolean;
  difficulty?: Difficulty;
  groomed?: boolean;
}

/** Folds a reported item into what's already known under a key: open if any part is. */
function merge(prev: Reported | undefined, next: Reported): Reported {
  if (!prev) return next;
  return {
    open: prev.open || next.open,
    hold: (prev.hold || next.hold) && !(prev.open || next.open),
    // The hardest section's sign speaks for the run.
    difficulty: prev.difficulty ?? next.difficulty,
    groomed: (prev.groomed && prev.open) || (next.groomed && next.open) || false,
  };
}

function index<T extends { name: string }>(items: T[], toReported: (t: T) => Reported, aliases: Map<string, string>) {
  const exact = new Map<string, Reported>();
  const base = new Map<string, Reported>();
  for (const item of items) {
    const r = toReported(item);
    const name = aliases.get(nameKey(item.name)) ?? item.name;
    exact.set(nameKey(name), merge(exact.get(nameKey(name)), r));
    base.set(baseKey(name), merge(base.get(baseKey(name)), r));
  }
  return (name: string | null): Reported | null =>
    name ? (exact.get(nameKey(name)) ?? base.get(baseKey(name)) ?? null) : null;
}

const liftReported = (s: LiftStatus): Reported => ({ open: s === "open", hold: s === "hold" });

/**
 * The trail map's runs and lifts, each with the resort's status for it. A
 * run or lift the report doesn't name is `unlisted`, drawn faintly rather
 * than guessed open or closed.
 */
export function statusMap(
  resortId: string,
  map: FeatureCollection<Geometry, TrailMapProps>,
  terrain: TerrainStatus,
  theme: "light" | "dark",
): StatusMap {
  const aliases = new Map(Object.entries(TRAIL_MAPS[resortId]?.aliases ?? {}).map(([from, to]) => [nameKey(from), to]));
  const trail = index(terrain.trails, (t) => ({ open: t.open, difficulty: t.difficulty, groomed: t.groomed }), aliases);
  const lift = index(terrain.lifts, (l) => liftReported(l.status), aliases);

  const features: Feature<Geometry, StatusProps>[] = map.features.map((f) => {
    const p = f.properties;
    const r = p.kind === "run" ? trail(p.name) : lift(p.name);
    const status: MapStatus = !r ? "unlisted" : r.open ? "open" : r.hold ? "hold" : "closed";
    const difficulty = r?.difficulty && r.difficulty !== "other" ? r.difficulty : (OSM_DIFFICULTY[p.difficulty ?? ""] ?? "other");
    return {
      type: "Feature",
      geometry: f.geometry,
      properties: {
        kind: p.kind,
        name: p.name,
        status,
        difficulty: p.kind === "lift" ? "other" : difficulty,
        groomed: r?.groomed ?? false,
        color: p.kind === "lift" ? (theme === "dark" ? "#ffd43b" : "#c92a2a") : difficultyColor(difficulty, theme),
      },
    };
  });

  const exact = new Set<string>();
  const base = new Set<string>();
  for (const f of map.features) {
    if (f.properties.kind !== "run" || !f.properties.name) continue;
    exact.add(nameKey(f.properties.name));
    base.add(baseKey(f.properties.name));
  }
  const unmatched = terrain.trails
    .filter((t) => {
      const name = aliases.get(nameKey(t.name)) ?? t.name;
      return !exact.has(nameKey(name)) && !base.has(baseKey(name));
    })
    .map((t) => t.name);

  return { features: { type: "FeatureCollection", features }, unmatched };
}
