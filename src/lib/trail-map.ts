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
   * The OpenSkiMap ski areas whose runs and lifts make the map, when that
   * isn't just the one with the resort's id: OpenSkiMap re-keys an area now
   * and then, and one report can cover two areas (Loveland Basin and Valley).
   */
  skiAreas?: string[];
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
  // Arapahoe Basin
  "1e281ff389476a82150ad7ef7be5f1ea48edd5e5": {
    aliases: {
      "Cabins Glades": "Cabin Glades",
      "Lower Chisholm Trail": "Chisolm Trail",
      "Upper Chisholm Trail": "Chisolm Trail",
      "North Fork": "Noth Fork",
      "TB Glades": "TB Glade",
      "West Gully": "West Gullly",
      "1st Alley - David's Run": "David's Run",
      Scudder: "Skudder",
      "Bailey Bros.": "Bailey Brothers",
      "SG 1": "Steep Gully 1",
      "SG 2": "Steep Gully 2",
      "SG 3": "Steep Gully 3",
      "SG 4": "Steep Gully 4",
      "SG 5": "Steep Gully 5",
      "Pika Place Carpet": "Pika Place",
    },
    // The summit at the top of Lenawee and Zuma; the rest by their lifts and runs.
    peaks: [
      { name: "Summit", at: [-105.8744, 39.6245] },
      { name: "Montezuma Bowl", at: [-105.883, 39.618] },
      { name: "The Beavers", at: [-105.8825, 39.626] },
      { name: "Pallavicini", at: [-105.876, 39.6322] },
      { name: "East Wall", at: [-105.866, 39.633] },
    ],
    // From the base area off US 6, looking south up the mountain.
    view: { bearing: 190, pitch: 50 },
  },
  // Aspen Mountain
  "2a2d5ad1138c3aac0abe644e073bee96589412d4": {
    aliases: {
      "Here's to...": "Here's Too...",
      "Legal Tender": "Legel Tender",
      Powerline: "Powerline I",
      "Kleenex Corner": "Kleenex Cornner",
      "Red's": "Reds Run",
      "5th Avenue (West)": "West 5th Ave",
      "Gentleman's Ridge": "Gent's Ridge",
      "One And Two Leaf": "1 & 2 Leaf",
      "Pussyfoot Steeps": "Pussyfoot",
    },
    // The summit at the top of Silver Queen; Bell and Ruthie's by their runs and lift.
    peaks: [
      { name: "Aspen Mountain", at: [-106.8194, 39.1513] },
      { name: "Bell Mountain", at: [-106.8192, 39.165] },
      { name: "Ruthie's", at: [-106.8271, 39.1626] },
    ],
    // From town at the gondola, looking south up the mountain.
    view: { bearing: 180, pitch: 50 },
  },
  // Snowmass (OpenSkiMap's "Aspen Snowmass")
  ab35349ba4e03d734a486561e99d5be0b772449f: {
    skiAreas: ["03b56bd47b26c384d82474a2fb4b3fbc3a0c4a31"],
    aliases: {
      "Hanging Vly Glades": "Hanging Valley Glades",
      Powerline: "Powerline Glades",
      "West 1 & 2": "West I",
    },
    // Sam's Knob is OpenStreetMap's summit; the rest at the tops of their lifts.
    peaks: [
      { name: "The Cirque", at: [-106.9647, 39.16] },
      { name: "Big Burn", at: [-106.969, 39.176] },
      { name: "High Alpine", at: [-106.9526, 39.1688] },
      { name: "Elk Camp", at: [-106.9266, 39.1689] },
      { name: "Sam's Knob", at: [-106.9729, 39.1874] },
    ],
    // From the Snowmass Village Mall, looking south-southwest up to the Cirque.
    view: { bearing: 195, pitch: 50 },
  },
  // Beaver Creek (OpenSkiMap's "Beaver Creek Resort (Arrowhead Mountain)", the whole resort)
  "7017f6efbc9eec1b154159dc64b3c62edad86e57": {
    skiAreas: ["1185f0916cf0cbf03f6b75c9d1449b86afb1516d"],
    aliases: {
      "Leav the Beav": "Leave the Beav",
      "Barrel Stave": "Barrell Stave",
      "Centennial - Flats": "Centennial",
      "Centennial - Finish Face": "Centennial",
      "Centennial - Hohum": "Centennial",
      "Centennial - Spruce Face": "Centennial",
      "Gosawk Connector": "Goshawk Connector",
      "Kestrel  Lower": "Kestral",
      "Kestrel  Middle": "Kestral",
      "Kestrel  Upper": "Kestral",
      "BC Expressway - Lower": "Beaver Creek Mountain Expressway",
      "BC Expressway - Upper": "Beaver Creek Mountain Expressway",
      "Primrose- BG to AH": "Primrose",
      "Primrose- Straw. Park to BG": "Primrose",
      "Primrose-Larkspur to Straw": "Primrose",
      "Larkspur - Lower": "Larkspur Bowl",
      "Larkspur - Upper": "Larkspur Bowl",
      "Anderson's Alley": "Anderson Skiway",
      Borders: "Borders Skiway",
      Creekside: "Creekside Skiway",
      "Pines/Chateau": "Borders Pines Chateau Skiway",
      Rhubarb: "Rihubarb Skiway",
      Ridgepoint: "Ridgepoint Skiway",
      "Saddleridge Skiway": "Saddleridge Way",
      Wampum: "Wampum Skiway",
      "Lower BC Mtn Express": "Lower Beaver Creek Mountain Express Lift",
      "Upper BC Mtn Express": "Upper Beaver Creek Mountain Express Lift",
    },
    // Summits and bowls at the tops of their lifts: Cinch, Grouse Mountain, Larkspur, Rose Bowl, Bachelor Gulch, Arrow Bahn.
    peaks: [
      { name: "Beaver Creek Mountain", at: [-106.5085, 39.5663] },
      { name: "Grouse Mountain", at: [-106.5236, 39.57] },
      { name: "Larkspur Bowl", at: [-106.5444, 39.5824] },
      { name: "Rose Bowl", at: [-106.5048, 39.5773] },
      { name: "Bachelor Gulch", at: [-106.5456, 39.6064] },
      { name: "Arrowhead", at: [-106.5533, 39.6126] },
    ],
    // From Beaver Creek Village, looking south up Centennial.
    view: { bearing: 175, pitch: 50 },
  },
  // Breckenridge
  e1eb4ed2f10fc217647fa66ff48d640814d0c4f7: {
    skiAreas: ["27206747b07d41c64659c2ffd8753c554127752d"],
    aliases: { "Deja Vu": "Déjà Vu" },
    // Each peak at the top of its highest lift: Kensho, Independence, Imperial, Mercury, Falcon.
    peaks: [
      { name: "Peak 6", at: [-106.1083, 39.4945] },
      { name: "Peak 7", at: [-106.0936, 39.4816] },
      { name: "Peak 8", at: [-106.1013, 39.4727] },
      { name: "Peak 9", at: [-106.0812, 39.4583] },
      { name: "Peak 10", at: [-106.0744, 39.4536] },
    ],
    // From town, looking west up Peaks 7 through 10.
    view: { bearing: 265, pitch: 50 },
  },
  // Copper Mountain
  "0bab3102857cf4c7243d3db844c283a24413fa28": {
    aliases: {
      "Marvin Garden": "Marvin Gardens",
      "Sail Away Glades": "Sail Away Glade",
      "Slip Not": "Slip Knot",
      "The Taco": "The Taco / Curecanti",
      "Easy Road": "EZ Road",
      "Central Park on Loverly": "Central Park",
      "Slingshot/Glide": "Slingshot",
    },
    // OpenStreetMap's summits, by the resort's names for them.
    peaks: [
      { name: "Copper Peak", at: [-106.1571, 39.469] },
      { name: "Union Peak", at: [-106.1749, 39.4683] },
      { name: "Tucker Mountain", at: [-106.1802, 39.4552] },
    ],
    // From Center Village, looking south up the front side.
    view: { bearing: 190, pitch: 50 },
  },
  // Crested Butte
  c7ba44969ddc615ea94968125fc96d9b584c388f: {
    aliases: {
      "Houston's Access": "Houston Access",
      "Little Lizzy": "Little Lizzie",
      "Spellbound Glade": "Spellbound Glades",
      "Fredo's North Face Cliffs": "Fredo's",
      "Banana High Entrance": "Upper Banana Entrance",
      "Spruce Carpet": "Spruce Conveyor",
      "High Lift T-Bar": "The High Lift",
      "North Face Lift T-Bar": "North Face Lift",
    },
    // The summit is OpenStreetMap's; the bowls by their runs and lifts.
    peaks: [
      { name: "Crested Butte", at: [-106.9437, 38.8833] },
      { name: "North Face", at: [-106.9335, 38.891] },
      { name: "Paradise Bowl", at: [-106.9417, 38.8905] },
      { name: "Teocalli", at: [-106.9454, 38.8979] },
      { name: "Phoenix Bowl", at: [-106.9262, 38.8907] },
    ],
    // From the base area at Mountaineer Square, looking southeast up to the peak.
    view: { bearing: 125, pitch: 50 },
  },
  // Eldora
  "1f25a1eacb8cc9814282d91ae00fd9af7a533d0e": {
    skiAreas: ["a2909bf21b379e545b5be4f1dbe9b6c334e9e41c"],
    aliases: { "4 O'Clock": "Four O'Clock Trail" },
    // At the tops of the Corona and Indian Peaks lifts.
    peaks: [
      { name: "Corona", at: [-105.6077, 39.9411] },
      { name: "Indian Peaks", at: [-105.6006, 39.9377] },
    ],
    // From the base lodges, looking west up the mountain.
    view: { bearing: 265, pitch: 50 },
  },
  // Loveland Basin and Loveland Valley: one report, so each draws both areas.
  ...Object.fromEntries(
    ["1dd2321e1ddaeaba8ad3d040cd145bd2ad08c028", "e0538ef0f9aa7a9d8b5f5efbb289419018cb0ebc"].map((id) => [
      id,
      {
        skiAreas: ["1dd2321e1ddaeaba8ad3d040cd145bd2ad08c028", "e0538ef0f9aa7a9d8b5f5efbb289419018cb0ebc"],
        aliases: {
          "So. Turtle Creek": "South Turtle Creek",
          "No. Turtle Creek": "North Turtle Creek",
          "So. Blackjack": "South Blackjack",
          "No. Blackjack": "North Blackjack",
          "# 4 Headwall": "No. 4 Headwall",
          "Wild Child Chutes": "Wild Child",
          "North Star Bowl": "North Star",
          "Rainbow Magic Carpet": "Rainbow",
        },
        // The Divide at the top of Lift 9; Ptarmigan at the top of its lift; the Valley by Lift 3.
        peaks: [
          { name: "Continental Divide", at: [-105.9262, 39.6735] },
          { name: "Ptarmigan", at: [-105.9135, 39.6697] },
          { name: "Loveland Valley", at: [-105.879, 39.683] },
        ],
        // From the base area off I-70, looking west-southwest up to the Divide.
        view: { bearing: 240, pitch: 50 },
      } satisfies TrailMapSite,
    ]),
  ),
  // Powderhorn
  ad4b81c2172308bc79a3d488e3908f5663a3059e: {
    // The rim of the Grand Mesa, along the tops of West End and Flat Top Flyer.
    peaks: [
      { name: "Grand Mesa", at: [-108.154, 39.054] },
      { name: "West End", at: [-108.1693, 39.0529] },
    ],
    // From the base lodge, looking south up to the rim.
    view: { bearing: 180, pitch: 50 },
  },
  // Steamboat
  "1b452491f464540026e80e10ab6d7290b414c1f6": {
    skiAreas: ["5267096488ef4504f32f94de066e28cd88b7830e"],
    aliases: {
      "Wild Blue Gondola Lower": "Wild Blue Gondola I",
      "Wild Blue Gondola Upper": "Wild Blue Gondola II",
      "Buckaroo Carpet": "Buckaroo",
    },
    // OpenStreetMap's summits; Thunderhead and Pioneer Ridge at the tops of their lifts.
    peaks: [
      { name: "Mount Werner", at: [-106.7403, 40.4561] },
      { name: "Storm Peak", at: [-106.7493, 40.4523] },
      { name: "Sunshine Peak", at: [-106.7486, 40.4487] },
      { name: "Thunderhead", at: [-106.7739, 40.4533] },
      { name: "Pioneer Ridge", at: [-106.7543, 40.4651] },
    ],
    // From Gondola Square, looking east up to Storm Peak.
    view: { bearing: 105, pitch: 50 },
  },
  // Telluride
  c036edc54d4fe7d4c6f93de5b9f3dcaff34a5a64: {
    aliases: {
      "Humboldt Draw": "Humbolt Draw",
      "O’Riley’s": "O'Reilly's",
      "Double Cabin (Upper)": "Double Cabins",
      "Double Cabin (Lower)": "Double Cabins",
      "Meadows – South": "Meadows",
      "Meadows – North": "Meadows",
    },
    // OpenStreetMap's summits; Revelation Bowl and See Forever by their lift and run.
    peaks: [
      { name: "Gold Hill", at: [-107.8234, 37.8942] },
      { name: "Palmyra Peak", at: [-107.8292, 37.8836] },
      { name: "Bald Mountain", at: [-107.8467, 37.8964] },
      { name: "Revelation Bowl", at: [-107.8215, 37.901] },
      { name: "See Forever", at: [-107.826, 37.92] },
    ],
    // From town, looking south up the face of the mountain.
    view: { bearing: 190, pitch: 50 },
  },
  // Vail
  "88a22ba23468cf120025366ef40f004c9043546e": {
    aliases: {
      "Mil Creek Road": "Mill Creek Road",
      "Ruder's - Lower": "Ruder's Run",
      "Ruder's - Upper": "Ruder's Run",
      "Fall Line - Race Trail": "Fall Line",
      "Golden Peak Race - Race Trail": "Golden Peak Race",
      "Slalom Alley - Race Trail": "Slalom Alley",
      "Inner Mongolia": "Inner Mongolia Bowl",
      "Outer Mongolia": "Outer Mongolia Bowl",
      "Mountaintop Express #4": "Mountain Top Express Lift",
      "Mongolia Platter #22": "Mongolia",
      "Wapiti Platter #24": "Wapiti",
      "Golden Peak T-Bar": "Golden Peak",
      "Adventure Ridge Tubing #28": "Tubing Hill Lift",
    },
    // The front side's peak and bowl, then the Back Bowls and Blue Sky Basin, by their lifts.
    peaks: [
      { name: "Golden Peak", at: [-106.3515, 39.6289] },
      { name: "Game Creek Bowl", at: [-106.376, 39.608] },
      { name: "Sun Down Bowl", at: [-106.365, 39.597] },
      { name: "China Bowl", at: [-106.33, 39.595] },
      { name: "Mongolia", at: [-106.31, 39.598] },
      { name: "Blue Sky Basin", at: [-106.318, 39.575] },
    ],
    // From Vail Village, looking south up the front side to the Back Bowls; a little flatter so they show.
    view: { bearing: 180, pitch: 45 },
  },
  // Winter Park
  eac3283b22abc1d56081b11e2c4867209961f982: {
    aliases: {
      "Baldys Chute": "Baldy's",
      "Jeffs Chute": "Jeff's",
      "Johnstones Junction": "Johnstone Junction",
      "Willets Way": "Willett's Way",
      "Corridor Mary Jane to Winter Park": "Corridor",
      "Village Way - Bowl": "Village Way",
      "Village Way - Switchyard": "Village Way",
      "Village Way - Mountain Road": "Village Way",
      "Village Way - Parkway Bypass": "Village Way",
      "Village Way - Switchyard to Mountain Road": "Village Way",
      "Village Way - Tunnel to Parkway": "Village Way",
      Cabriolet: "Village Cabriolet",
      Endeavour: "Endeavor",
      "Hi-Lonesome Express": "High Lonesome Express",
    },
    // Each territory at the top of its lift: the Gondola, Super Gauge, Wild Spur, Eagle Wind, Panoramic.
    peaks: [
      { name: "Winter Park", at: [-105.7752, 39.8746] },
      { name: "Mary Jane", at: [-105.772, 39.8587] },
      { name: "Vasquez Ridge", at: [-105.7888, 39.8707] },
      { name: "Eagle Wind", at: [-105.7824, 39.8558] },
      { name: "Parsenn Bowl", at: [-105.7819, 39.8443] },
    ],
    // From the base village, looking south-southwest up the mountain.
    view: { bearing: 200, pitch: 50 },
  },
  // Wolf Creek: its report gives counts only, so runs and lifts draw unreported.
  "0509d7d69847b7f5da4850cc299a909099d5382f": {
    // At the tops of their lifts and runs: Alberta, the Waterfall gates, Treasure Stoke, Bonanza.
    peaks: [
      { name: "Alberta Peak", at: [-106.789, 37.4554] },
      { name: "Waterfall", at: [-106.792, 37.4625] },
      { name: "Treasure", at: [-106.803, 37.4628] },
      { name: "Bonanza", at: [-106.8059, 37.4692] },
    ],
    // From the base area off US 160, looking southwest up the mountain.
    view: { bearing: 210, pitch: 50 },
  },
};

export const TRAIL_MAP_RESORTS: readonly string[] = Object.keys(TRAIL_MAPS);

/** The OpenSkiMap ski areas a resort's trail map is built from. */
export const trailMapSkiAreas = (resortId: string): string[] => TRAIL_MAPS[resortId]?.skiAreas ?? [resortId];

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

/** Lowercased letters and digits only, accents dropped; "&" read as "and". */
export function nameKey(name: string): string {
  return name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/['’`]/g, "")
    .replace(/[^a-z0-9]+/g, "");
}

const SECTION_WORDS = /\b(upper|lower|middle|mid|top|bottom)\b/gi;

/**
 * A looser key, for a second try: anything in parentheses, section words, a
 * leading "the", a trailing "road" or "trail", and a lift's trailing "Lift",
 * "Chair" or number dropped. "Go Devil - Upper", "Lower Go Devil" and "Go
 * Devil (U)" → "godevil"; "Two Sled Road" → "twosled"; "Double Barrel 2" →
 * "doublebarrel"; "Earl's Express #38", "Earl's Express Lift" → "earlsexpress";
 * "Centennial Express: Chair 6" → "centennialexpress".
 */
export function baseKey(name: string): string {
  const loose = name
    .replace(/\([^)]*\)/g, " ")
    .replace(SECTION_WORDS, " ")
    .replace(/^\s*the\s+/i, "")
    .replace(/[\s:,]+(chair|lift)\s*#?\s*\d+\s*$/i, "")
    .replace(/\s*#\s*\d+\s*$/, "")
    .replace(/[\s\-–—:,]+$/, "")
    .replace(/\s+(chair\s?lift|lift|chair)\s*$/i, "")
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
