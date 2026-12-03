/**
 * The drive to a Colorado ski resort, stretch by stretch, from wherever
 * you are: Vail → Montrose → Telluride, or Vail → Glenwood Springs → Aspen,
 * each stretch with its travel time and what CDOT reports on it.
 *
 * The mountain highways are a small graph — towns where you change road,
 * joined by stretches of CDOT-milepointed highway with a typical drive time.
 * The best route is the quickest path from the town nearest you, with a
 * closed stretch (a crash closure on Glenwood Canyon, Independence Pass for
 * the winter) priced out so the route goes round it when there's a way.
 * Live COtrip travel times replace the typical ones where CDOT measures
 * that stretch (I-70 between Denver and Vail).
 *
 * Built from the same cached COtrip feeds as `/api/roads`: no extra trips
 * upstream. Pure: `sources/cached.ts` supplies the feeds.
 */

import { distanceMiles } from "./geo";
import {
  issueOrder,
  issuesAlong,
  LEVEL_RANK,
  RESORT_ACCESS,
  routeKey,
  routeLabel,
  segmentStatus,
  SLOW_MPH,
  stretchesAlong,
  worse,
  type CotripFeed,
  type Leg,
  type RoadFeeds,
  type RoadIssue,
  type RoadLevel,
  type SegmentStatus,
} from "./roads";
import type { LatLng } from "./types";

// ---------------------------------------------------------------------------
// The graph

/**
 * Whether a stretch of the drive ends at this town: always (Denver, Vail —
 * where people start, and where CDOT's I-70 travel times end), only when you
 * change road there (Glenwood Springs, Montrose), or never (Grand Junction,
 * Ridgway: a turn on the way that isn't worth a stop in the list).
 */
type Stop = "always" | "turn" | "never";

interface Town {
  name: string;
  at: LatLng;
  stop: Stop;
}

export const TOWNS = {
  denver: { name: "Denver", at: [39.703, -105.199], stop: "always" },
  boulder: { name: "Boulder", at: [40.015, -105.27], stop: "always" },
  empire: { name: "Empire (US 40)", at: [39.757, -105.66], stop: "turn" },
  loveland: { name: "Loveland", at: [39.68, -105.898], stop: "turn" },
  silverthorne: { name: "Silverthorne", at: [39.632, -106.071], stop: "turn" },
  frisco: { name: "Frisco", at: [39.578, -106.094], stop: "turn" },
  copper: { name: "Copper Mountain", at: [39.502, -106.151], stop: "turn" },
  vail: { name: "Vail", at: [39.642, -106.374], stop: "always" },
  avon: { name: "Avon", at: [39.631, -106.522], stop: "never" },
  glenwood: { name: "Glenwood Springs", at: [39.55, -107.324], stop: "turn" },
  grandJunction: { name: "Grand Junction", at: [39.064, -108.551], stop: "never" },
  delta: { name: "Delta", at: [38.742, -108.069], stop: "never" },
  montrose: { name: "Montrose", at: [38.478, -107.876], stop: "turn" },
  ridgway: { name: "Ridgway", at: [38.153, -107.756], stop: "never" },
  placerville: { name: "Placerville", at: [38.016, -108.053], stop: "never" },
  telluride: { name: "Telluride", at: [37.937, -107.812], stop: "always" },
  ouray: { name: "Ouray", at: [38.023, -107.671], stop: "never" },
  silverton: { name: "Silverton", at: [37.812, -107.664], stop: "never" },
  purgatory: { name: "Purgatory", at: [37.63, -107.814], stop: "never" },
  durango: { name: "Durango", at: [37.275, -107.88], stop: "turn" },
  hesperus: { name: "Hesperus", at: [37.299, -108.055], stop: "never" },
  pagosa: { name: "Pagosa Springs", at: [37.269, -107.01], stop: "turn" },
  wolfCreek: { name: "Wolf Creek Pass", at: [37.474, -106.793], stop: "never" },
  southFork: { name: "South Fork", at: [37.67, -106.64], stop: "turn" },
  gunnison: { name: "Gunnison", at: [38.545, -106.925], stop: "turn" },
  crestedButte: { name: "Crested Butte", at: [38.869, -106.988], stop: "always" },
  lakeCity: { name: "Lake City", at: [38.03, -107.315], stop: "never" },
  monarch: { name: "Monarch", at: [38.512, -106.332], stop: "never" },
  poncha: { name: "Poncha Springs", at: [38.513, -106.077], stop: "turn" },
  leadville: { name: "Leadville", at: [39.25, -106.292], stop: "turn" },
  skiCooper: { name: "Ski Cooper", at: [39.361, -106.301], stop: "never" },
  aspen: { name: "Aspen", at: [39.191, -106.818], stop: "always" },
  sunlight: { name: "Sunlight", at: [39.4, -107.339], stop: "never" },
  powderhorn: { name: "Powderhorn", at: [39.069, -108.151], stop: "never" },
  keystone: { name: "Keystone", at: [39.605, -105.954], stop: "never" },
  abasin: { name: "Arapahoe Basin", at: [39.642, -105.872], stop: "never" },
  breckenridge: { name: "Breckenridge", at: [39.481, -106.045], stop: "never" },
  kremmling: { name: "Kremmling", at: [40.059, -106.389], stop: "never" },
  steamboat: { name: "Steamboat Springs", at: [40.457, -106.804], stop: "always" },
  winterPark: { name: "Winter Park", at: [39.887, -105.762], stop: "never" },
  fraser: { name: "Fraser", at: [39.945, -105.817], stop: "never" },
  granby: { name: "Granby", at: [40.086, -105.939], stop: "turn" },
  eldora: { name: "Eldora", at: [39.938, -105.583], stop: "never" },
} satisfies Record<string, Town>;

export type TownId = keyof typeof TOWNS;

const town = (id: TownId): Town => TOWNS[id];

/** Months (1–12) a road is closed for the winter, and the usual words for it. */
interface Seasonal {
  closed: (month: number, day: number) => boolean;
  note: string;
}

/** A stretch between two towns, either way. */
interface Edge {
  a: TownId;
  b: TownId;
  /** CDOT's mile points for the stretch, from `a` to `b`. Empty off the state highways CDOT reports. */
  legs: Leg[];
  /** A usual drive in good weather, minutes. */
  minutes: number;
  seasonal?: Seasonal;
}

const i70 = (from: number, to: number): Leg => ({ route: "I-70", from, to });
const leg = (route: string, from: number, to: number): Leg => ({ route, from, to });

/** Independence Pass opens the Thursday before Memorial Day and closes in early November. */
const INDEPENDENCE_PASS: Seasonal = {
  closed: (month, day) => month >= 11 || month <= 4 || (month === 5 && day < 22),
  note: "Independence Pass is closed for the winter (usually November to late May)",
};

/** Mile points are CDOT's (I-70's match its exit numbers); minutes are a usual dry-road drive. */
export const EDGES: readonly Edge[] = [
  // I-70, east to west.
  { a: "denver", b: "empire", legs: [i70(259.8, 232)], minutes: 30 },
  { a: "empire", b: "loveland", legs: [i70(232, 216)], minutes: 15 },
  { a: "loveland", b: "silverthorne", legs: [i70(216, 205)], minutes: 13 },
  { a: "silverthorne", b: "frisco", legs: [i70(205, 201)], minutes: 5 },
  { a: "frisco", b: "copper", legs: [i70(201, 195)], minutes: 7 },
  { a: "copper", b: "vail", legs: [i70(195, 176)], minutes: 22 },
  { a: "vail", b: "avon", legs: [i70(176, 167)], minutes: 10 },
  { a: "avon", b: "glenwood", legs: [i70(167, 116.2)], minutes: 50 },
  { a: "glenwood", b: "grandJunction", legs: [i70(116.2, 31)], minutes: 80 },
  // Off I-70 near Denver and in Summit County.
  { a: "denver", b: "boulder", legs: [], minutes: 35 },
  { a: "boulder", b: "eldora", legs: [leg("CO 119", 41.9, 25.1)], minutes: 40 },
  { a: "silverthorne", b: "keystone", legs: [leg("US 6", 208.7, 214)], minutes: 10 },
  { a: "keystone", b: "abasin", legs: [leg("US 6", 214, 219)], minutes: 10 },
  { a: "frisco", b: "breckenridge", legs: [leg("CO 9", 97.2, 86)], minutes: 20 },
  { a: "silverthorne", b: "kremmling", legs: [leg("CO 9", 101.6, 139)], minutes: 45 },
  { a: "kremmling", b: "steamboat", legs: [leg("US 40", 182, 134)], minutes: 55 },
  // Berthoud Pass and Middle Park.
  { a: "empire", b: "winterPark", legs: [leg("US 40", 258.3, 231.5)], minutes: 35 },
  { a: "winterPark", b: "fraser", legs: [leg("US 40", 231.5, 226)], minutes: 7 },
  { a: "fraser", b: "granby", legs: [leg("US 40", 226, 211.6)], minutes: 15 },
  { a: "granby", b: "kremmling", legs: [leg("US 40", 211.6, 182)], minutes: 30 },
  // Leadville and the Roaring Fork.
  { a: "copper", b: "leadville", legs: [leg("CO 91", 0, 22.6)], minutes: 30 },
  { a: "leadville", b: "skiCooper", legs: [leg("US 24", 180, 165)], minutes: 15 },
  { a: "leadville", b: "aspen", legs: [leg("CO 82", 67.4, 41.9)], minutes: 80, seasonal: INDEPENDENCE_PASS },
  { a: "glenwood", b: "aspen", legs: [leg("CO 82", 0, 41.9)], minutes: 55 },
  { a: "glenwood", b: "sunlight", legs: [], minutes: 20 },
  { a: "grandJunction", b: "powderhorn", legs: [i70(31, 49), leg("CO 65", 0, 20)], minutes: 50 },
  // US 50 and the San Juans.
  { a: "grandJunction", b: "delta", legs: [leg("US 50", 31.8, 66.6)], minutes: 40 },
  { a: "delta", b: "montrose", legs: [leg("US 50", 66.6, 92.4)], minutes: 25 },
  { a: "montrose", b: "ridgway", legs: [leg("US 550", 130.2, 106)], minutes: 27 },
  { a: "ridgway", b: "placerville", legs: [leg("CO 62", 0, 23.4)], minutes: 27 },
  { a: "placerville", b: "telluride", legs: [leg("CO 145", 86, 71.6)], minutes: 22 },
  { a: "ridgway", b: "ouray", legs: [leg("US 550", 106, 98.1)], minutes: 15 },
  { a: "ouray", b: "silverton", legs: [leg("US 550", 98.1, 74.9)], minutes: 45 },
  { a: "silverton", b: "purgatory", legs: [leg("US 550", 74.9, 50)], minutes: 35 },
  { a: "purgatory", b: "durango", legs: [leg("US 550", 50, 27)], minutes: 30 },
  { a: "durango", b: "hesperus", legs: [leg("US 160", 86, 72)], minutes: 18 },
  { a: "durango", b: "pagosa", legs: [leg("US 160", 86, 145.8)], minutes: 60 },
  { a: "pagosa", b: "wolfCreek", legs: [leg("US 160", 145.8, 167)], minutes: 30 },
  { a: "wolfCreek", b: "southFork", legs: [leg("US 160", 167, 186.1)], minutes: 25 },
  { a: "montrose", b: "gunnison", legs: [leg("US 50", 92.4, 157)], minutes: 65 },
  { a: "gunnison", b: "crestedButte", legs: [leg("CO 135", 0, 27.5)], minutes: 35 },
  { a: "gunnison", b: "lakeCity", legs: [leg("US 50", 157, 147), leg("CO 149", 117.5, 72)], minutes: 65 },
  { a: "gunnison", b: "monarch", legs: [leg("US 50", 157, 190.3)], minutes: 40 },
  { a: "monarch", b: "poncha", legs: [leg("US 50", 190.3, 216)], minutes: 25 },
  { a: "poncha", b: "denver", legs: [leg("US 285", 126.9, 250.1)], minutes: 150 },
];

/**
 * Where each Colorado resort is on the graph, and where its drive starts
 * when we don't know where you are. Resorts left out (Cuchara) keep the
 * single drive in `RESORT_ACCESS`.
 */
export const RESORT_TOWN: Record<string, { at: TownId; from: TownId }> = {
  "1e281ff389476a82150ad7ef7be5f1ea48edd5e5": { at: "abasin", from: "denver" },
  "7d855b81e131f7cb7bdbc7b55e47a18d3ccb5e67": { at: "keystone", from: "denver" },
  e1eb4ed2f10fc217647fa66ff48d640814d0c4f7: { at: "breckenridge", from: "denver" },
  "0bab3102857cf4c7243d3db844c283a24413fa28": { at: "copper", from: "denver" },
  "88a22ba23468cf120025366ef40f004c9043546e": { at: "vail", from: "denver" },
  "7017f6efbc9eec1b154159dc64b3c62edad86e57": { at: "avon", from: "denver" },
  "1dd2321e1ddaeaba8ad3d040cd145bd2ad08c028": { at: "loveland", from: "denver" },
  e0538ef0f9aa7a9d8b5f5efbb289419018cb0ebc: { at: "loveland", from: "denver" },
  eac3283b22abc1d56081b11e2c4867209961f982: { at: "winterPark", from: "denver" },
  "373a02db6285697930ff19ce91fcef9b39c1a9e6": { at: "fraser", from: "denver" },
  "9153444372de6ac1b7b4c41695defb5ee00eff1c": { at: "granby", from: "denver" },
  "1f25a1eacb8cc9814282d91ae00fd9af7a533d0e": { at: "eldora", from: "boulder" },
  "1b452491f464540026e80e10ab6d7290b414c1f6": { at: "steamboat", from: "denver" },
  eab18a57c052bcafbf57e634afd881a21f0d683e: { at: "steamboat", from: "denver" },
  ab35349ba4e03d734a486561e99d5be0b772449f: { at: "aspen", from: "denver" },
  "2a2d5ad1138c3aac0abe644e073bee96589412d4": { at: "aspen", from: "denver" },
  "0469463129ab65721499780f98a6394662564f32": { at: "aspen", from: "denver" },
  aecc514c89c8ea9a6b3b8bac5e7468ef23917b60: { at: "aspen", from: "denver" },
  c4431109a3fd5c562c509e2320a86c169aed0dd7: { at: "sunlight", from: "denver" },
  caf0bd6c118f5974144ef382d4a267f5aefb2366: { at: "skiCooper", from: "denver" },
  "5ede6ebf2bd9af0e484fc98ac28adad189d9f44d": { at: "leadville", from: "denver" },
  cbf5bcc5f265cec9368d353e2ab6ecb6c9e41a4c: { at: "monarch", from: "denver" },
  c7ba44969ddc615ea94968125fc96d9b584c388f: { at: "crestedButte", from: "denver" },
  "02af76862bbc9a55d3685f3ef4d42e7a9f08078f": { at: "gunnison", from: "denver" },
  c036edc54d4fe7d4c6f93de5b9f3dcaff34a5a64: { at: "telluride", from: "denver" },
  "75955c98ed35f6d8fc77cfebbe3268c7a881e981": { at: "ouray", from: "montrose" },
  "66ebd7d72089d0697f49126b4fe6bfadbb08f9e0": { at: "purgatory", from: "durango" },
  c1e3e5942014417c1872f2bf705b955779841e78: { at: "silverton", from: "durango" },
  e5f4b1bcc8fd4f5b7eb5d83f200efe20530a0a88: { at: "silverton", from: "durango" },
  d0b74dba1347b773c1512a6d8b8ce0e5d4dfe299: { at: "hesperus", from: "durango" },
  "0509d7d69847b7f5da4850cc299a909099d5382f": { at: "wolfCreek", from: "pagosa" },
  e7ebb3255ce1842cdc7d0aeee4018f5abeaf4b83: { at: "lakeCity", from: "gunnison" },
  ad4b81c2172308bc79a3d488e3908f5663a3059e: { at: "powderhorn", from: "grandJunction" },
};

/**
 * COtrip's measured travel times, by the stretch of the drive they cover.
 * Only I-70 between Denver and Vail is measured; a time of 0 means CDOT has
 * no reading and the usual time stands.
 */
export const LIVE_ROUTES: Record<string, string> = {
  "denver>vail": "070W260 DEN/C-470 (VMS) to Vail",
  "vail>denver": "070E177 Vail (VMS) to DEN/C-470",
  "denver>loveland": "070W260 DEN/C-470 (VMS) to Tunnel (east entrance)",
  "empire>vail": "070W232 US 40/Empire to Vail",
  "silverthorne>vail": "070W205 Silverthorne to Vail",
  "copper>vail": "070W195 Copper (VMS) to Vail",
  "vail>frisco": "070E177 Vail (VMS) to Frisco",
  "copper>frisco": "070E195 Copper (VMS) to Frisco",
};

// ---------------------------------------------------------------------------
// Closures and direction

/**
 * Priced into a stretch CDOT has closed: the route goes round when there's a
 * way that costs less than this much extra, and otherwise stays put, marked
 * closed — a crash closure may clear before you get there, and a six-hour
 * detour by Salida isn't one anybody takes.
 */
const CLOSED_PENALTY = 180;

/** A road shut for the winter has no way through. */
const SEASONAL_PENALTY = 10_000;

/** +1 when the issue is only for traffic with the mile points rising (east or north), -1 falling, 0 both ways. */
function closedHeading(issue: RoadIssue): number {
  if (/\b(east|north)bound\b/i.test(issue.title)) return 1;
  if (/\b(west|south)bound\b/i.test(issue.title)) return -1;
  return 0;
}

/** Whether a closure on this leg stops traffic going from `leg.from` to `leg.to`. */
function blocks(issue: RoadIssue, l: Leg): boolean {
  if (issue.kind !== "closure" || issue.upcoming) return false;
  if (routeKey(l.route) !== issue.route || issue.fromMile === null) return false;
  const lo = Math.min(l.from, l.to);
  const hi = Math.max(l.from, l.to);
  if ((issue.toMile ?? issue.fromMile) < lo - 0.5 || issue.fromMile > hi + 0.5) return false;
  const heading = closedHeading(issue);
  return heading === 0 || heading === Math.sign(l.to - l.from);
}

/** The legs of an edge in the direction of travel. */
function directed(edge: Edge, from: TownId): Leg[] {
  if (edge.a === from) return edge.legs;
  return [...edge.legs].reverse().map((l) => ({ route: l.route, from: l.to, to: l.from }));
}

interface Step {
  edge: Edge;
  from: TownId;
  to: TownId;
  legs: Leg[];
  closures: RoadIssue[];
  seasonal: string | null;
}

function step(edge: Edge, from: TownId, issues: RoadIssue[], date: Date): Step {
  const legs = directed(edge, from);
  const closures = issues.filter((i) => legs.some((l) => blocks(i, l)));
  const seasonal = edge.seasonal?.closed(date.getMonth() + 1, date.getDate()) ? edge.seasonal.note : null;
  return { edge, from, to: edge.a === from ? edge.b : edge.a, legs, closures, seasonal };
}

/** With `ignoreClosures`, CDOT's closures are left out but a road shut for the winter still is: that's the usual way then. */
const stepCost = (s: Step, ignoreClosures: boolean) =>
  s.edge.minutes + (!ignoreClosures && s.closures.length > 0 ? CLOSED_PENALTY : 0) + (s.seasonal ? SEASONAL_PENALTY : 0);

/** The quickest path between two towns (Dijkstra; the graph is a few dozen towns). */
function shortest(from: TownId, to: TownId, issues: RoadIssue[], date: Date, ignoreClosures = false): { steps: Step[]; cost: number } | null {
  const dist = new Map<TownId, number>([[from, 0]]);
  const prev = new Map<TownId, Step>();
  const done = new Set<TownId>();
  while (true) {
    let here: TownId | null = null;
    for (const [id, d] of dist) if (!done.has(id) && (here === null || d < dist.get(here)!)) here = id;
    if (here === null) return null;
    if (here === to) break;
    done.add(here);
    for (const edge of EDGES) {
      if (edge.a !== here && edge.b !== here) continue;
      const s = step(edge, here, issues, date);
      const d = dist.get(here)! + stepCost(s, ignoreClosures);
      if (d < (dist.get(s.to) ?? Infinity)) {
        dist.set(s.to, d);
        prev.set(s.to, s);
      }
    }
  }
  const steps: Step[] = [];
  for (let at = to; at !== from; ) {
    const s = prev.get(at)!;
    steps.unshift(s);
    at = s.from;
  }
  return { steps, cost: dist.get(to)! };
}

// ---------------------------------------------------------------------------
// Where you start

/** Further than this from every town on the graph, the drive starts from the resort's usual town. */
export const MAX_APPROACH_MILES = 60;

/**
 * Towns this much further than the nearest one are no place to start: a
 * straight line to them may cross a mountain range (Vail to Aspen is 30
 * miles as the crow flies, two hours by road).
 */
const START_SPREAD_MILES = 10;

/** Another nearby town has to save this much over the nearest before the drive starts there. */
const START_SAVING_MINUTES = 15;

/** Roads wind: a straight-line distance this many times over, at this speed, for the drive to the first town. */
const ROAD_FACTOR = 1.3;
const APPROACH_MPH = 40;

const approachMinutes = (miles: number) => Math.round(((miles * ROAD_FACTOR) / APPROACH_MPH) * 60);

// ---------------------------------------------------------------------------
// The answer

export interface DriveLeg {
  from: string;
  to: string;
  /** "I-70", "US 50 · US 550". */
  roads: string;
  minutes: number;
  /** The usual time, for "15 min slower than usual". */
  usualMinutes: number;
  /** Whether `minutes` is COtrip's measured time rather than the usual one. */
  live: boolean;
  slow: boolean;
  /** Worst thing happening now on this stretch. */
  level: RoadLevel;
  /** Why the stretch can't be driven right now, when it can't: CDOT's closure, or a seasonal one. */
  closed: string | null;
  /** What's on the road, worst first; upcoming closures last. */
  issues: RoadIssue[];
  /** COtrip's stretches with what plow drivers last reported, in driving order. */
  segments: SegmentStatus[];
  /** Points along the way, for matching NWS alerts in the browser. */
  points: LatLng[];
}

export interface DrivePlan {
  /** False when the server has no COtrip key. */
  enabled: boolean;
  /** False for a resort we have no drive for. */
  covered: boolean;
  /** Where the drive starts: a town on the graph. */
  start: string;
  /** Whether `start` was picked from your location, and the drive to it. */
  fromYou: boolean;
  approachMinutes: number | null;
  legs: DriveLeg[];
  totalMinutes: number;
  /** Set when the usual way is closed and this goes round it. */
  detour: string | null;
  missing: CotripFeed[];
}

const EMPTY: Omit<DrivePlan, "enabled" | "covered"> = {
  start: "",
  fromYou: false,
  approachMinutes: null,
  legs: [],
  totalMinutes: 0,
  detour: null,
  missing: [],
};

export const disabledPlan = (): DrivePlan => ({ enabled: false, covered: false, ...EMPTY });

/** Whether the drive's run of steps ends at this town. */
function breaksAt(steps: Step[], i: number): boolean {
  if (i === steps.length - 1) return true;
  const t = town(steps[i].to);
  if (t.stop === "always") return true;
  if (t.stop === "never") return false;
  const roads = (s: Step) => new Set(s.legs.map((l) => routeKey(l.route)));
  const a = roads(steps[i]);
  return ![...roads(steps[i + 1])].some((r) => a.has(r));
}

/** A few points along each COtrip stretch, and the towns, for alert matching. */
function pointsAlong(steps: Step[], stretches: { paths: LatLng[][] }[]): LatLng[] {
  const out: LatLng[] = [town(steps[0].from).at, ...steps.map((s) => town(s.to).at)];
  for (const s of stretches) {
    for (const path of s.paths) {
      const every = Math.max(1, Math.floor(path.length / 4));
      for (let i = 0; i < path.length; i += every) out.push(path[i]);
    }
  }
  return out;
}

function buildLeg(steps: Step[], feeds: RoadFeeds): DriveLeg {
  const legs = steps.flatMap((s) => s.legs);
  const stretches = stretchesAlong(legs, feeds.segments ?? []);
  const segments = stretches.map(segmentStatus);
  const issues = issuesAlong(legs, feeds, segments);
  const usual = steps.reduce((n, s) => n + s.edge.minutes, 0);

  const from = steps[0].from;
  const to = steps.at(-1)!.to;
  const measured = LIVE_ROUTES[`${from}>${to}`];
  const t = measured ? (feeds.travel ?? []).find((x) => x.name === measured) : undefined;
  const minutes = t ? Math.round(t.seconds / 60) : usual;
  const mph = t?.miles ? t.miles / (t.seconds / 3600) : null;
  const slow = t ? (mph !== null && mph < SLOW_MPH) || minutes >= usual * 1.25 + 5 : false;

  const closure = steps.flatMap((s) => s.closures)[0];
  const seasonal = steps.find((s) => s.seasonal)?.seasonal ?? null;
  const closed = closure ? closure.title : seasonal;
  const now = issues.filter((i) => !i.upcoming);
  let level = now.reduce<RoadLevel>((acc, i) => worse(acc, i.level), "clear");
  if (closed) level = "closed";
  else if (slow) level = worse(level, "caution");

  const roads = [...new Set(legs.map((l) => routeLabel(routeKey(l.route) ?? l.route)))].join(" · ");
  return {
    from: town(from).name,
    to: town(to).name,
    roads,
    minutes,
    usualMinutes: usual,
    live: Boolean(t),
    slow,
    level,
    closed,
    issues: issues.sort(issueOrder),
    segments,
    points: pointsAlong(steps, stretches),
  };
}

/**
 * The drive to `resortId`, from the town nearest `you` (or the resort's
 * usual starting town), split into the stretches between the towns where
 * you change road.
 */
export function buildDrive(resortId: string, you: LatLng | null, feeds: RoadFeeds, now: number): DrivePlan {
  const missing = (["segments", "incidents", "planned", "travel"] as const)
    .filter((k) => feeds[k] === null)
    .map((k) => ({ segments: "roadConditions", incidents: "incidents", planned: "plannedEvents", travel: "destinations" })[k] as CotripFeed);
  const date = new Date(now);
  const issues = [...(feeds.incidents ?? []), ...(feeds.planned ?? [])];
  const place = RESORT_TOWN[resortId];

  if (!place) {
    // A resort off the graph keeps its one drive from RESORT_ACCESS.
    const access = RESORT_ACCESS[resortId];
    if (!access) return { enabled: true, covered: false, ...EMPTY, missing };
    const stretches = stretchesAlong(access.legs, feeds.segments ?? []);
    const segments = stretches.map(segmentStatus);
    const found = issuesAlong(access.legs, feeds, segments).sort(issueOrder);
    const level = found.filter((i) => !i.upcoming).reduce<RoadLevel>((acc, i) => worse(acc, i.level), "clear");
    const closure = found.find((i) => i.kind === "closure" && !i.upcoming);
    return {
      enabled: true,
      covered: true,
      ...EMPTY,
      start: access.origin,
      legs: [
        {
          from: access.origin,
          to: "",
          roads: [...new Set(access.legs.map((l) => routeLabel(routeKey(l.route) ?? l.route)))].join(" · "),
          minutes: 0,
          usualMinutes: 0,
          live: false,
          slow: false,
          level,
          closed: closure?.title ?? null,
          issues: found,
          segments,
          points: stretches.flatMap((s) => s.paths.map((p) => p[Math.floor(p.length / 2)])),
        },
      ],
      missing,
    };
  }

  // Start from whichever nearby town gets you there soonest.
  type Start = { from: TownId; approach: number; path: { steps: Step[]; cost: number } };
  const total = (s: Start) => s.approach + s.path.cost;
  let best: Start | null = null;
  if (you) {
    const near = (Object.keys(TOWNS) as TownId[])
      .map((id) => ({ id, miles: distanceMiles(you, town(id).at) }))
      .sort((a, b) => a.miles - b.miles);
    let first: Start | null = null;
    for (const { id, miles } of near) {
      if (miles > MAX_APPROACH_MILES || miles > near[0].miles + START_SPREAD_MILES) break;
      const path = id === place.at ? { steps: [], cost: 0 } : shortest(id, place.at, issues, date);
      if (!path) continue;
      const start = { from: id, approach: approachMinutes(miles), path };
      first ??= start;
      if (!best || total(start) < total(best)) best = start;
    }
    if (first && best && total(first) - total(best) < START_SAVING_MINUTES) best = first;
  }
  const fromYou = best !== null;
  if (!best) {
    const path = shortest(place.from, place.at, issues, date);
    if (!path) return { enabled: true, covered: false, ...EMPTY, missing };
    best = { from: place.from, approach: 0, path };
  }

  const steps = best.path.steps;
  const runs: Step[][] = [];
  let run: Step[] = [];
  steps.forEach((s, i) => {
    run.push(s);
    if (breaksAt(steps, i)) {
      runs.push(run);
      run = [];
    }
  });
  const legs = runs.map((r) => buildLeg(r, feeds));

  // A detour: the route with closures ignored would have been different.
  let detour: string | null = null;
  const usual = steps.length > 0 ? shortest(best.from, place.at, issues, date, true) : null;
  if (usual) {
    const blocked = usual.steps.find((s) => s.closures.length > 0);
    const same = usual.steps.length === steps.length && usual.steps.every((s, i) => s.edge === steps[i].edge);
    if (blocked && !same) {
      detour = `${blocked.closures[0].title} between ${town(blocked.from).name} and ${town(blocked.to).name}, so this goes the long way round.`;
    }
  }

  return {
    enabled: true,
    covered: true,
    start: town(best.from).name,
    fromYou,
    approachMinutes: fromYou ? best.approach : null,
    legs,
    totalMinutes: legs.reduce((n, l) => n + l.minutes, 0),
    detour,
    missing,
  };
}

/** Worst first, for a summary dot. */
export const planLevel = (plan: DrivePlan): RoadLevel =>
  plan.legs.reduce<RoadLevel>((acc, l) => (LEVEL_RANK[l.level] < LEVEL_RANK[acc] ? l.level : acc), "clear");
