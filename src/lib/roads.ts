/**
 * Getting to a Colorado ski resort: road conditions, closures, chain and
 * traction laws and I-70 travel times from CDOT's COtrip feeds, matched to
 * the usual drive to each resort.
 *
 * Every COtrip record names a route and a mile point (or a range of them),
 * so a resort's drive is a list of legs — a route between two mile points —
 * and anything on those miles is on the way. That catches the closure at
 * Floyd Hill on the way to Vail, which a distance-from-the-resort test
 * never would.
 *
 * Pure: `sources/upstream.ts` fetches, this parses and matches.
 */

import type { LatLng } from "./types";

export const COTRIP_BASE = "https://data.cotrip.org/api/v1";

export type CotripFeed = "roadConditions" | "incidents" | "plannedEvents" | "destinations" | "weatherStations" | "snowPlows";

export const COTRIP_FEEDS: readonly CotripFeed[] = ["roadConditions", "incidents", "plannedEvents", "destinations"];

/** One page of a feed. Pages after the first carry the `next-offset` header of the one before. */
export function cotripUrl(feed: CotripFeed, apiKey: string, offset: string | null = null): string {
  const params = new URLSearchParams({ apiKey });
  if (offset) params.set("offset", offset);
  return `${COTRIP_BASE}/${feed}?${params}`;
}

/**
 * The next page's offset from a `next-offset` header, or null on the last
 * page. COtrip sends it Python-quoted (`b'…'`) and sends `None` when done.
 */
export function nextOffset(header: string | null): string | null {
  if (!header) return null;
  const value = header.replace(/^b'(.*)'$/, "$1").trim();
  return value && value !== "None" ? value : null;
}

// ---------------------------------------------------------------------------
// Routes and legs

/**
 * One key for a route however a feed spells it: "I-70", "I-70E", "US 24A",
 * "US-6E" and "CO-82E" become "I 70", "I 70", "US 24", "US 6", "CO 82".
 * Direction letters and COtrip's segment suffixes (24A, 36B) both go; the
 * mile points tell segments apart.
 */
export function routeKey(name: string): string | null {
  const m = /^\s*(I|US|CO|SH|C|E)[\s-]*(\d+)/i.exec(name);
  if (!m) return null;
  const prefix = m[1].toUpperCase() === "SH" ? "CO" : m[1].toUpperCase();
  return `${prefix} ${Number(m[2])}`;
}

/** "I 70" → "I-70", "US 6" stays: how CDOT signs them. */
export function routeLabel(key: string): string {
  return key.replace(/^(I|C|E) /, "$1-");
}

/** A stretch of road between two mile points, either way round. */
export interface Leg {
  route: string;
  from: number;
  to: number;
}

/** A COtrip travel-time route, by its exact name in the `destinations` feed. */
export interface TravelRoute {
  /** What we call it: "C-470 → Vail". */
  label: string;
  name: string;
}

export interface ResortAccess {
  /** Where the drive starts, for "Roads from Denver". */
  origin: string;
  legs: Leg[];
  /** Outbound first, then the drive home. */
  travel: TravelRoute[];
}

/**
 * An incident's mile point can be a few tenths off the road it's on — an
 * interchange at mile 259.8 reported at 260 — so incidents get this much
 * leeway at each end of a leg. Road stretches get none: they share their end
 * points with the next stretch, which mustn't count as on the way.
 */
const MILE_SLACK = 0.5;

/** Less shared road than this is two stretches meeting end to end, a few hundredths apart. */
const MIN_SHARED_MILES = 0.25;

/** Whether a stretch of `route` from `lo` to `hi` shares road with the leg. */
function segmentOnLeg(leg: Leg, route: string, lo: number, hi: number): boolean {
  if (routeKey(leg.route) !== route) return false;
  const shared = Math.min(hi, Math.max(leg.from, leg.to)) - Math.max(lo, Math.min(leg.from, leg.to));
  return shared > MIN_SHARED_MILES;
}

/** Whether anything at `route` between mile points `a` and `b` is on one of the legs. */
export function onLegs(legs: Leg[], route: string | null, a: number | null, b: number | null): boolean {
  if (!route || a === null) return false;
  const lo = Math.min(a, b ?? a);
  const hi = Math.max(a, b ?? a);
  return legs.some(
    (leg) =>
      routeKey(leg.route) === route &&
      lo <= Math.max(leg.from, leg.to) + MILE_SLACK &&
      hi >= Math.min(leg.from, leg.to) - MILE_SLACK,
  );
}

// ---------------------------------------------------------------------------
// Parsing

/** Road condition levels, worst first. */
export type RoadLevel = "closed" | "chains" | "traction" | "caution" | "clear";

export const LEVEL_RANK: Record<RoadLevel, number> = { closed: 0, chains: 1, traction: 2, caution: 3, clear: 4 };

export const worse = (a: RoadLevel, b: RoadLevel): RoadLevel => (LEVEL_RANK[a] <= LEVEL_RANK[b] ? a : b);

/** One of COtrip's forecast-sized stretches of road and what plow drivers last reported on it. */
export interface RoadSegment {
  id: string;
  /** Route key ("I 70"). */
  route: string;
  /** COtrip's short name: "Vail Pass-Copper Mtn". */
  name: string;
  fromMile: number;
  toMile: number;
  /** "Icy spots", "Snow packed spots"… — empty when nobody has said. */
  conditions: string[];
  level: RoadLevel;
  /** The road itself, simplified, for the map. */
  paths: LatLng[][];
}

/**
 * How far a simplified road may stray from COtrip's line, in degrees — about
 * 20 m. Statewide that keeps one point in eleven: some 16,000 instead of
 * 185,000, a few hundred KB instead of several MB.
 */
export const SIMPLIFY_DEGREES = 0.0002;

/** Douglas–Peucker over [lat, lng] points, treating degrees as flat — fine at 20 m. */
export function simplify(points: LatLng[], tolerance = SIMPLIFY_DEGREES): LatLng[] {
  if (points.length < 3) return points;
  const keep = new Uint8Array(points.length);
  keep[0] = keep[points.length - 1] = 1;
  const stack: [number, number][] = [[0, points.length - 1]];
  while (stack.length > 0) {
    const [a, b] = stack.pop()!;
    const [ay, ax] = points[a];
    const [by, bx] = points[b];
    const dx = bx - ax;
    const dy = by - ay;
    const length2 = dx * dx + dy * dy;
    let worst = 0;
    let at = -1;
    for (let i = a + 1; i < b; i++) {
      const [py, px] = points[i];
      const t = length2 === 0 ? 0 : Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / length2));
      const d = Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
      if (d > worst) {
        worst = d;
        at = i;
      }
    }
    if (worst > tolerance) {
      keep[at] = 1;
      stack.push([a, at], [at, b]);
    }
  }
  return points.filter((_, i) => keep[i]);
}

const round5 = (n: number) => Math.round(n * 1e5) / 1e5;

function position(v: unknown): LatLng | null {
  if (!Array.isArray(v) || typeof v[0] !== "number" || typeof v[1] !== "number") return null;
  const [lng, lat] = v as number[];
  // COtrip sometimes ends a line at 0,0.
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || (lat === 0 && lng === 0)) return null;
  return [round5(lat), round5(lng)];
}

/** A LineString's or MultiLineString's lines as [lat, lng], simplified. */
export function linePaths(geometry: unknown): LatLng[][] {
  const g = geometry as { type?: unknown; coordinates?: unknown } | null;
  if (!g || !Array.isArray(g.coordinates)) return [];
  const lines = g.type === "MultiLineString" ? (g.coordinates as unknown[]) : g.type === "LineString" ? [g.coordinates] : [];
  return lines
    .map((l) => simplify((Array.isArray(l) ? l : []).map(position).filter((p): p is LatLng => p !== null)))
    .filter((l) => l.length >= 2);
}

/** A Point's or MultiPoint's points as [lat, lng]. */
export function pointsOf(geometry: unknown): LatLng[] {
  const g = geometry as { type?: unknown; coordinates?: unknown } | null;
  if (!g || !Array.isArray(g.coordinates)) return [];
  const raw = g.type === "Point" ? [g.coordinates] : g.type === "MultiPoint" ? (g.coordinates as unknown[]) : [];
  return raw.map(position).filter((p): p is LatLng => p !== null);
}

/** "9-11 icy spots, snow packed spots" → ["Icy spots", "Snow packed spots"]. */
export function conditionWords(description: string): string[] {
  return description
    .replace(/^[\d\s-]+(?=[a-z])/i, "")
    .split(/\s*,\s*/)
    .map((s) => s.trim())
    .filter(Boolean)
    .map((s) => s[0].toUpperCase() + s.slice(1));
}

export function conditionLevel(words: string[]): RoadLevel {
  let level: RoadLevel = "clear";
  for (const w of words) {
    const lower = w.toLowerCase();
    if (/clos/.test(lower)) level = worse(level, "closed");
    else if (lower !== "dry") level = worse(level, "caution");
  }
  return level;
}

interface Feature {
  geometry?: unknown;
  properties?: Record<string, unknown>;
}

function features(json: unknown): Feature[] {
  const list = (json as { features?: unknown })?.features;
  return Array.isArray(list) ? (list as Feature[]) : [];
}

const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const str = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);

/** The `roadConditions` feed. Operator reports only; the NWS forecast text attached to each is dropped. */
export function parseRoadConditions(json: unknown): RoadSegment[] {
  const out: RoadSegment[] = [];
  for (const f of features(json)) {
    const p = f.properties ?? {};
    const route = routeKey(str(p.routeName) ?? "");
    const a = num(p.primaryMP);
    const b = num(p.secondaryMP);
    if (!route || a === null || b === null) continue;
    const reports = Array.isArray(p.currentConditions) ? (p.currentConditions as Record<string, unknown>[]) : [];
    const conditions = [
      ...new Set(
        reports
          .filter((c) => c.sourceType !== "NDFD")
          .flatMap((c) => conditionWords(str(c.conditionDescription) ?? ""))
          .filter((w) => !/^(no data|forecast text included)$/i.test(w)),
      ),
    ];
    out.push({
      id: String(p.id ?? `${route}:${a}`),
      route,
      name: str(p.nameId) ?? str(p.name) ?? routeLabel(route),
      fromMile: Math.min(a, b),
      toMile: Math.max(a, b),
      conditions,
      level: conditionLevel(conditions),
      paths: linePaths(f.geometry),
    });
  }
  return out;
}

export type IssueKind = "closure" | "chain law" | "traction law" | "crash" | "construction" | "conditions" | "slow" | "incident";

/** Something on the road: an incident, a planned event, a bad stretch or a slow drive. */
export interface RoadIssue {
  id: string;
  kind: IssueKind;
  level: RoadLevel;
  /** Route key, or null for a travel-time route. */
  route: string | null;
  fromMile: number | null;
  toMile: number | null;
  /** "I-70 closed eastbound", "Traction law on US 6". */
  title: string;
  /** "near Floyd Hill" — CDOT's own place description, when it gives a short one. */
  where: string | null;
  /** CDOT's full traveler message. */
  message: string;
  /** ISO; for a scheduled closure, when this window starts and ends. */
  startsAt: string | null;
  endsAt: string | null;
  /** A planned closure that hasn't started yet; it doesn't count toward the resort's status. */
  upcoming: boolean;
  /** Where it is on the map (the start, for one with a start and an end); null for a travel time or a stretch. */
  at: LatLng | null;
}

interface LaneImpact {
  direction?: unknown;
  laneCount?: unknown;
  closedLaneTypes?: unknown;
}

/**
 * Directions with every through lane shut. CDOT marks a full closure as
 * "through lanes"; a construction closure sometimes lists each lane instead
 * ("left lane", "right lane" on a two-lane side), which comes to the same.
 */
export function closedDirections(laneImpacts: unknown): string[] {
  if (!Array.isArray(laneImpacts)) return [];
  const out: string[] = [];
  for (const impact of laneImpacts as LaneImpact[]) {
    const types = Array.isArray(impact.closedLaneTypes) ? (impact.closedLaneTypes as unknown[]).map(String) : [];
    const lanes = types.filter((t) => /lane/i.test(t) && !/shoulder/i.test(t));
    const count = num(impact.laneCount) ?? 0;
    const all = lanes.some((t) => /through lanes|all lanes/i.test(t)) || (count > 0 && lanes.length >= count);
    if (all && typeof impact.direction === "string") out.push(impact.direction.toLowerCase());
  }
  return out;
}

/** Whether any lane is closed in any direction (short of all of them). */
function anyLaneClosed(laneImpacts: unknown): boolean {
  if (!Array.isArray(laneImpacts)) return false;
  return (laneImpacts as LaneImpact[]).some(
    (i) => Array.isArray(i.closedLaneTypes) && (i.closedLaneTypes as unknown[]).some((t) => /lane/i.test(String(t)) && !/shoulder/i.test(String(t))),
  );
}

const bound = (direction: string) => `${direction}bound`;

/** "(near Floyd Hill)" → "near Floyd Hill": the first short parenthetical in CDOT's message. */
export function placeOf(message: string): string | null {
  const m = /\(([^()]{3,60})\)/.exec(message);
  return m ? m[1].trim() : null;
}

/**
 * CDOT's messages are plain text, except that a combined one sometimes joins
 * its parts with a literal `<br/>`. Those become line breaks; any other tag
 * is dropped. The page renders the result as text, never as HTML.
 */
export function cleanMessage(message: string): string {
  return message
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]*>/g, "")
    .replace(/[ \t]+\n/g, "\n")
    .trim();
}

/** What an incident or event is, how bad, and what to call it. */
export function classify(p: Record<string, unknown>): { kind: IssueKind; level: RoadLevel; title: string } | null {
  const route = routeKey(str(p.routeName) ?? "");
  const label = route ? routeLabel(route) : (str(p.routeName) ?? "the road");
  const category = (str(p.category) ?? "").toLowerCase();
  const type = str(p.type) ?? "";
  const lowerType = type.toLowerCase();
  const message = (str(p.travelerInformationMessage) ?? "").toLowerCase();
  const impacts = Array.isArray(p.additionalImpacts) ? (p.additionalImpacts as unknown[]).map((s) => String(s).toLowerCase()) : [];
  const bothWays = impacts.includes("impacts both directions");
  // On a two-lane road, a flagger running one lane at a time shows up as one
  // side's lane closed — that's a delay, not a closure.
  const alternating = impacts.some((s) => s.startsWith("alternating")) || /alternating traffic/.test(message);

  const closed = alternating ? [] : closedDirections(p.laneImpacts);
  const isClosure =
    category.includes("closure") ||
    /clos(ed|ure)/.test(lowerType) ||
    closed.length > 0 ||
    /\broad closed\b/.test(message);
  if (isClosure) {
    const dir = closed.length === 1 && !bothWays ? ` ${bound(closed[0])}` : "";
    const seasonal = /season/.test(lowerType) ? " for the season" : "";
    return { kind: "closure", level: "closed", title: `${label} closed${dir}${seasonal}` };
  }

  if (category.includes("weather restriction") || /chain|traction/.test(lowerType)) {
    if (/commercial/.test(lowerType)) return { kind: "chain law", level: "caution", title: `Commercial chain law on ${label}` };
    if (/chain/.test(lowerType)) return { kind: "chain law", level: "chains", title: `Chain law on ${label}` };
    if (/traction/.test(lowerType)) return { kind: "traction law", level: "traction", title: `Traction law on ${label}` };
    return { kind: "incident", level: "caution", title: `${type || "Weather restriction"} on ${label}` };
  }

  const dir = typeof p.direction === "string" && !bothWays ? ` ${bound(p.direction.toLowerCase())}` : "";
  if (category === "crash" || /crash/.test(lowerType)) return { kind: "crash", level: "caution", title: `Crash on ${label}${dir}` };

  const laneClosed = anyLaneClosed(p.laneImpacts);
  if (/construction|maintenance|work/.test(category) || /construction|maintenance|paving|bridge/.test(lowerType)) {
    if (alternating) return { kind: "construction", level: "caution", title: `Alternating traffic on ${label}` };
    if (laneClosed) return { kind: "construction", level: "caution", title: `Lane closed on ${label}${dir}` };
    // Shoulder work and the like: not worth a line.
    return null;
  }

  // A standing oversize-load ban (Wolf Creek Pass has one most of the winter) doesn't touch a car.
  if (/oversize loads are prohibited/.test(message) && !laneClosed && !alternating) return null;

  if (alternating) return { kind: "incident", level: "caution", title: `Alternating traffic on ${label}` };
  // CDOT title-cases its types ("Disabled Vehicle"); the rest of the page is in sentence case.
  const what = type ? type[0].toUpperCase() + type.slice(1).toLowerCase() : "Incident";
  return { kind: "incident", level: "caution", title: `${what} on ${label}${dir}` };
}

/** An incident or planned event's mile points: one marker, or a start and end. */
function miles(p: Record<string, unknown>): [number | null, number | null] {
  const marker = num(p.marker);
  if (marker !== null) return [marker, marker];
  const a = num(p.startMarker);
  const b = num(p.endMarker);
  return [a ?? b, b ?? a];
}

function issueFrom(f: Feature, timing: { startsAt: string | null; endsAt: string | null; upcoming: boolean }): RoadIssue | null {
  const p = f.properties ?? {};
  const what = classify(p);
  const route = routeKey(str(p.routeName) ?? "");
  if (!what || !route) return null;
  const [a, b] = miles(p);
  const message = cleanMessage(str(p.travelerInformationMessage) ?? "");
  return {
    id: String(p.id ?? `${route}:${a}:${what.title}`),
    ...what,
    route,
    fromMile: a === null ? null : Math.min(a, b ?? a),
    toMile: a === null ? null : Math.max(a, b ?? a),
    where: placeOf(message),
    message,
    ...timing,
    at: pointsOf(f.geometry)[0] ?? null,
  };
}

/** The `incidents` feed: everything happening now. */
export function parseRoadIncidents(json: unknown): RoadIssue[] {
  return features(json).flatMap((f) => {
    const issue = issueFrom(f, { startsAt: null, endsAt: null, upcoming: false });
    return issue ? [issue] : [];
  });
}

/** How far ahead a planned closure is worth knowing about. */
export const UPCOMING_MS = 24 * 60 * 60 * 1000;

interface Window {
  start: number;
  end: number | null;
}

function windows(p: Record<string, unknown>): Window[] {
  const schedule = Array.isArray(p.schedule) ? (p.schedule as Record<string, unknown>[]) : [];
  const parsed = schedule
    .map((w) => ({ start: Date.parse(String(w.startTime)), end: w.endTime ? Date.parse(String(w.endTime)) : null }))
    .filter((w) => Number.isFinite(w.start));
  if (parsed.length > 0) return parsed;
  const start = Date.parse(String(p.startTime));
  const clear = p.clearTime ? Date.parse(String(p.clearTime)) : NaN;
  return Number.isFinite(start) ? [{ start, end: Number.isFinite(clear) ? clear : null }] : [];
}

/**
 * The `plannedEvents` feed: work going on right now, and full closures that
 * start within the next day (an overnight I-70 closure is worth knowing
 * about before you leave). Everything else planned is left out.
 */
export function parsePlannedEvents(json: unknown, now: number): RoadIssue[] {
  const out: RoadIssue[] = [];
  for (const f of features(json)) {
    const p = f.properties ?? {};
    const ws = windows(p);
    const active = ws.find((w) => w.start <= now && (w.end === null || now < w.end));
    if (active) {
      const issue = issueFrom(f, {
        startsAt: new Date(active.start).toISOString(),
        endsAt: active.end === null ? null : new Date(active.end).toISOString(),
        upcoming: false,
      });
      if (issue) out.push(issue);
      continue;
    }
    const next = ws.filter((w) => w.start > now && w.start - now <= UPCOMING_MS).sort((a, b) => a.start - b.start)[0];
    if (!next) continue;
    const issue = issueFrom(f, {
      startsAt: new Date(next.start).toISOString(),
      endsAt: next.end === null ? null : new Date(next.end).toISOString(),
      upcoming: true,
    });
    if (issue?.kind === "closure") out.push(issue);
  }
  return out;
}

/** A COtrip travel-time route as measured now. */
export interface TravelTime {
  name: string;
  seconds: number;
  /** Route length along the mile points, for the average speed. */
  miles: number | null;
}

export function parseDestinations(json: unknown): TravelTime[] {
  return features(json).flatMap((f) => {
    const p = f.properties ?? {};
    const name = str(p.name);
    const seconds = num(p.travelTime);
    if (!name || seconds === null || seconds <= 0) return [];
    const parts = Array.isArray(p.segmentParts) ? (p.segmentParts as Record<string, unknown>[]) : [];
    let total: number | null = 0;
    for (const part of parts) {
      const a = num(part.startMarker);
      const b = num(part.endMarker);
      if (a === null || b === null || total === null) total = null;
      else total += Math.abs(b - a);
    }
    return [{ name, seconds, miles: parts.length > 0 && total ? total : null }];
  });
}

// ---------------------------------------------------------------------------
// Each resort's drive

/** Below this average a travel-time route counts as slow. I-70's mountain limits are 50–65 mph. */
export const SLOW_MPH = 40;

export interface TravelStatus {
  label: string;
  minutes: number;
  mph: number | null;
  slow: boolean;
}

export interface SegmentStatus {
  id: string;
  route: string;
  name: string;
  conditions: string[];
  level: RoadLevel;
}

export interface ResortRoads {
  origin: string;
  /** Worst thing happening now on the drive. */
  level: RoadLevel;
  /** One line for the list: the worst issue, or how the roads are. */
  headline: string;
  /**
   * Whether it's worth a line on the resort's row: a closure, a chain or
   * traction law, snow or ice on the road, or a slow drive. A stalled car or
   * one lane shut for work is on most of I-70 most days — that waits in the
   * resort's sheet.
   */
  notable: boolean;
  segments: SegmentStatus[];
  /** Worst first; upcoming closures last. */
  issues: RoadIssue[];
  travel: TravelStatus[];
}

export interface RoadFeeds {
  segments: RoadSegment[] | null;
  incidents: RoadIssue[] | null;
  planned: RoadIssue[] | null;
  travel: TravelTime[] | null;
}

/** What `/api/roads` answers. */
export interface RoadsData {
  /** False when the server has no COtrip key; the page shows nothing. */
  enabled: boolean;
  /** Feeds that failed this time round; the rest is still shown. */
  missing: CotripFeed[];
  resorts: Record<string, ResortRoads>;
}

const FEED_OF: Record<keyof RoadFeeds, CotripFeed> = {
  segments: "roadConditions",
  incidents: "incidents",
  planned: "plannedEvents",
  travel: "destinations",
};

export function missingFeeds(feeds: RoadFeeds): CotripFeed[] {
  return (Object.keys(FEED_OF) as (keyof RoadFeeds)[]).filter((k) => feeds[k] === null).map((k) => FEED_OF[k]);
}

/** Within a level, what matters most to someone about to drive. */
const KIND_RANK: Record<IssueKind, number> = {
  closure: 0,
  "chain law": 1,
  "traction law": 2,
  conditions: 3,
  slow: 4,
  crash: 5,
  incident: 6,
  construction: 7,
};

export function isNotable(issue: RoadIssue): boolean {
  return !issue.upcoming && (LEVEL_RANK[issue.level] <= LEVEL_RANK.traction || issue.kind === "conditions" || issue.kind === "slow");
}

export function issueOrder(a: RoadIssue, b: RoadIssue): number {
  if (a.upcoming !== b.upcoming) return a.upcoming ? 1 : -1;
  if (a.upcoming) return (a.startsAt ?? "").localeCompare(b.startsAt ?? "");
  return LEVEL_RANK[a.level] - LEVEL_RANK[b.level] || KIND_RANK[a.kind] - KIND_RANK[b.kind];
}

export function formatMinutes(minutes: number): string {
  if (minutes < 60) return `${minutes} min`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m === 0 ? `${h} h` : `${h} h ${m} min`;
}

/** COtrip's stretches of road on the legs, in the order you drive them. */
export function stretchesAlong(legs: Leg[], all: RoadSegment[]): RoadSegment[] {
  const out: RoadSegment[] = [];
  for (const leg of legs) {
    const along = all
      .filter((s) => segmentOnLeg(leg, s.route, s.fromMile, s.toMile))
      .sort((a, b) => (leg.from <= leg.to ? a.fromMile - b.fromMile : b.fromMile - a.fromMile));
    for (const s of along) if (!out.some((x) => x.id === s.id)) out.push(s);
  }
  return out;
}

/**
 * Incidents and planned events on the legs, plus a "conditions" issue for
 * each stretch with snow, ice or a closure reported. Unsorted.
 */
export function issuesAlong(legs: Leg[], feeds: RoadFeeds, segments: SegmentStatus[]): RoadIssue[] {
  const issues: RoadIssue[] = [...(feeds.incidents ?? []), ...(feeds.planned ?? [])].filter((i) =>
    onLegs(legs, i.route, i.fromMile, i.toMile),
  );
  for (const s of segments) {
    if (s.level === "clear") continue;
    issues.push({
      id: `segment:${s.id}`,
      kind: "conditions",
      level: s.level,
      route: s.route,
      fromMile: null,
      toMile: null,
      // "Dry, High wind" on one stretch: the dry part isn't the news.
      title: `${s.conditions.filter((c) => c.toLowerCase() !== "dry").join(", ")} on ${routeLabel(s.route)}`,
      where: s.name,
      message: "",
      startsAt: null,
      endsAt: null,
      upcoming: false,
      at: null,
    });
  }
  return issues;
}

export const segmentStatus = (s: RoadSegment): SegmentStatus => ({
  id: s.id,
  route: s.route,
  name: s.name,
  conditions: s.conditions,
  level: s.level,
});

/** One resort's drive: the stretches of road on it, what's happening there, and how long it's taking. */
export function buildResortRoads(access: ResortAccess, feeds: RoadFeeds): ResortRoads {
  const segments = stretchesAlong(access.legs, feeds.segments ?? []).map(segmentStatus);
  const issues = issuesAlong(access.legs, feeds, segments);

  const travel: TravelStatus[] = [];
  for (const route of access.travel) {
    const t = (feeds.travel ?? []).find((x) => x.name === route.name);
    if (!t) continue;
    const minutes = Math.round(t.seconds / 60);
    const mph = t.miles ? Math.round(t.miles / (t.seconds / 3600)) : null;
    const slow = mph !== null && mph < SLOW_MPH;
    travel.push({ label: route.label, minutes, mph, slow });
    if (slow) {
      issues.push({
        id: `travel:${route.name}`,
        kind: "slow",
        level: "caution",
        route: null,
        fromMile: null,
        toMile: null,
        title: `Slow traffic, ${route.label}`,
        where: null,
        message: `${formatMinutes(minutes)} right now, about ${mph} mph.`,
        startsAt: null,
        endsAt: null,
        upcoming: false,
        at: null,
      });
    }
  }

  issues.sort(issueOrder);
  const now = issues.filter((i) => !i.upcoming);
  const level = now.reduce<RoadLevel>((acc, i) => worse(acc, i.level), "clear");
  let headline: string;
  if (now.length > 0) {
    headline = now[0].title + (now.length > 1 ? ` · ${now.length - 1} more` : "");
  } else if (segments.some((s) => s.conditions.length > 0)) {
    headline = "Roads dry";
  } else {
    headline = "Nothing reported";
  }
  return { origin: access.origin, level, headline, notable: issues.some(isNotable), segments, issues, travel };
}

export function buildRoads(feeds: RoadFeeds, access: Record<string, ResortAccess> = RESORT_ACCESS): RoadsData {
  const resorts: Record<string, ResortRoads> = {};
  for (const [id, a] of Object.entries(access)) resorts[id] = buildResortRoads(a, feeds);
  return { enabled: true, missing: missingFeeds(feeds), resorts };
}

// ---------------------------------------------------------------------------
// The map layer

/** A stretch of road as the map draws it. */
export interface RoadMapSegment {
  id: string;
  route: string;
  name: string;
  /** What plow drivers reported. */
  conditions: string[];
  /** Chain and traction laws in force on this stretch: "Traction law on I-70". */
  laws: string[];
  /** The worse of the conditions and any law. */
  level: RoadLevel;
  paths: LatLng[][];
}

/** What `/api/road-map` answers: Colorado's state highways and what's happening on them. */
export interface RoadMapData {
  enabled: boolean;
  missing: CotripFeed[];
  segments: RoadMapSegment[];
  /** Incidents and planned events with a place on the map, worst drawn last. */
  issues: RoadIssue[];
}

/**
 * Chain and traction laws are posted over a range of miles that lines up
 * with COtrip's stretches, so each stretch a law covers takes the law's
 * color. Closures stay as markers: a half-mile closure would otherwise paint
 * a fifteen-mile stretch red.
 */
export function buildRoadMap(feeds: RoadFeeds): RoadMapData {
  const now = [...(feeds.incidents ?? []), ...(feeds.planned ?? [])];
  const laws = now.filter((i) => !i.upcoming && (i.kind === "chain law" || i.kind === "traction law"));
  const segments: RoadMapSegment[] = (feeds.segments ?? [])
    .filter((s) => s.paths.length > 0)
    .map((s) => {
      const leg: Leg = { route: s.route, from: s.fromMile, to: s.toMile };
      const on = laws.filter((l) => l.route && l.fromMile !== null && segmentOnLeg(leg, l.route, l.fromMile, l.toMile ?? l.fromMile));
      const level = on.reduce<RoadLevel>((acc, l) => worse(acc, l.level), s.level);
      return { id: s.id, route: s.route, name: s.name, conditions: s.conditions, laws: on.map((l) => l.title), level, paths: s.paths };
    });
  const issues = now
    .filter((i) => i.at !== null)
    // Upcoming first, then least to most serious, so the worst draws on top.
    .sort((a, b) => Number(b.upcoming) - Number(a.upcoming) || LEVEL_RANK[b.level] - LEVEL_RANK[a.level]);
  return { enabled: true, missing: missingFeeds(feeds), segments, issues };
}

// ---------------------------------------------------------------------------
// The drives. Mile points are CDOT's (I-70's match its exit numbers); where a
// resort sits partway along a COtrip stretch, the leg stops near it. Front
// Range drives start at C-470 (I-70 mile 259.8, US 285 mile 250.1); resorts far
// from Denver start at the nearest town people drive in from.

const i70 = (from: number, to: number): Leg => ({ route: "I-70", from, to });

const TO_TUNNEL: TravelRoute = { label: "C-470 → Eisenhower Tunnel", name: "070W260 DEN/C-470 (VMS) to Tunnel (east entrance)" };
const TO_VAIL: TravelRoute = { label: "C-470 → Vail", name: "070W260 DEN/C-470 (VMS) to Vail" };
const TO_IDAHO_SPRINGS: TravelRoute = { label: "C-470 → Idaho Springs", name: "070W260 DEN/C-470 (VMS) to Idaho Springs" };
const FROM_VAIL: TravelRoute = { label: "Vail → C-470", name: "070E177 Vail (VMS) to DEN/C-470" };
const FROM_COPPER: TravelRoute = { label: "Copper → C-470", name: "070E195 Copper (VMS) to DEN/C-470" };
const FROM_FRISCO: TravelRoute = { label: "Frisco → C-470", name: "070E201 Frisco (VMS) to DEN/C-470" };
const FROM_SILVERTHORNE: TravelRoute = { label: "Silverthorne → C-470", name: "070E204 Silverthorne to DEN/C-470" };
const FROM_SILVER_PLUME: TravelRoute = { label: "Silver Plume → C-470", name: "070E224 Silver Plume to DEN/C-470" };
const FROM_IDAHO_SPRINGS: TravelRoute = { label: "Idaho Springs → C-470", name: "070E236 Fall River to DEN/C-470" };

const SUMMIT_TRAVEL = [TO_TUNNEL, FROM_SILVERTHORNE];
const VAIL_TRAVEL = [TO_VAIL, FROM_VAIL];
const BERTHOUD_TRAVEL = [TO_IDAHO_SPRINGS, FROM_IDAHO_SPRINGS];

const ASPEN: ResortAccess = { origin: "Denver", legs: [i70(259.8, 116.2), { route: "CO 82", from: 0, to: 41.9 }], travel: VAIL_TRAVEL };
const STEAMBOAT: ResortAccess = {
  origin: "Denver",
  legs: [i70(259.8, 205), { route: "CO 9", from: 101.6, to: 139 }, { route: "US 40", from: 182, to: 121 }],
  travel: SUMMIT_TRAVEL,
};
const LOVELAND: ResortAccess = { origin: "Denver", legs: [i70(259.8, 216)], travel: [TO_TUNNEL, FROM_SILVER_PLUME] };
const LEADVILLE: ResortAccess = {
  origin: "Denver",
  legs: [i70(259.8, 195), { route: "CO 91", from: 0, to: 22.6 }],
  travel: [TO_TUNNEL, FROM_COPPER],
};
const GUNNISON_VIA_MONARCH: Leg[] = [
  { route: "US 285", from: 250.1, to: 126.9 },
  { route: "US 50", from: 216, to: 157 },
];
const DURANGO_NORTH = (to: number): ResortAccess => ({ origin: "Durango", legs: [{ route: "US 550", from: 27, to }], travel: [] });

/**
 * Resort id (see `public/resorts.json`) → the usual drive. Chapman Hill
 * (in Durango) and Echo Mountain (a few miles off I-70 at the edge of
 * Denver) have no drive worth showing and are left out.
 */
export const RESORT_ACCESS: Record<string, ResortAccess> = {
  // Arapahoe Basin
  "1e281ff389476a82150ad7ef7be5f1ea48edd5e5": {
    origin: "Denver",
    legs: [i70(259.8, 205), { route: "US 6", from: 208.7, to: 219 }],
    travel: SUMMIT_TRAVEL,
  },
  // Keystone
  "7d855b81e131f7cb7bdbc7b55e47a18d3ccb5e67": {
    origin: "Denver",
    legs: [i70(259.8, 205), { route: "US 6", from: 208.7, to: 214 }],
    travel: SUMMIT_TRAVEL,
  },
  // Breckenridge
  e1eb4ed2f10fc217647fa66ff48d640814d0c4f7: {
    origin: "Denver",
    legs: [i70(259.8, 203), { route: "CO 9", from: 97.2, to: 86 }],
    travel: [TO_TUNNEL, FROM_FRISCO],
  },
  // Copper Mountain
  "0bab3102857cf4c7243d3db844c283a24413fa28": { origin: "Denver", legs: [i70(259.8, 194)], travel: [TO_TUNNEL, FROM_COPPER] },
  // Vail
  "88a22ba23468cf120025366ef40f004c9043546e": { origin: "Denver", legs: [i70(259.8, 176)], travel: VAIL_TRAVEL },
  // Beaver Creek
  "7017f6efbc9eec1b154159dc64b3c62edad86e57": { origin: "Denver", legs: [i70(259.8, 167)], travel: VAIL_TRAVEL },
  // Loveland Basin, Loveland Valley
  "1dd2321e1ddaeaba8ad3d040cd145bd2ad08c028": LOVELAND,
  e0538ef0f9aa7a9d8b5f5efbb289419018cb0ebc: LOVELAND,
  // Winter Park
  eac3283b22abc1d56081b11e2c4867209961f982: {
    origin: "Denver",
    legs: [i70(259.8, 232), { route: "US 40", from: 258.3, to: 231.5 }],
    travel: BERTHOUD_TRAVEL,
  },
  // Colorado Adventure Park (Fraser)
  "373a02db6285697930ff19ce91fcef9b39c1a9e6": {
    origin: "Denver",
    legs: [i70(259.8, 232), { route: "US 40", from: 258.3, to: 226 }],
    travel: BERTHOUD_TRAVEL,
  },
  // Granby Ranch
  "9153444372de6ac1b7b4c41695defb5ee00eff1c": {
    origin: "Denver",
    legs: [i70(259.8, 232), { route: "US 40", from: 258.3, to: 211 }],
    travel: BERTHOUD_TRAVEL,
  },
  // Eldora
  "1f25a1eacb8cc9814282d91ae00fd9af7a533d0e": { origin: "Boulder", legs: [{ route: "CO 119", from: 41.9, to: 25.1 }], travel: [] },
  // Steamboat, Howelson Hill
  "1b452491f464540026e80e10ab6d7290b414c1f6": STEAMBOAT,
  eab18a57c052bcafbf57e634afd881a21f0d683e: STEAMBOAT,
  // Aspen Snowmass, Aspen Mountain, Aspen Highlands, Buttermilk
  ab35349ba4e03d734a486561e99d5be0b772449f: ASPEN,
  "2a2d5ad1138c3aac0abe644e073bee96589412d4": ASPEN,
  "0469463129ab65721499780f98a6394662564f32": ASPEN,
  aecc514c89c8ea9a6b3b8bac5e7468ef23917b60: ASPEN,
  // Sunlight (Glenwood Springs)
  c4431109a3fd5c562c509e2320a86c169aed0dd7: { origin: "Denver", legs: [i70(259.8, 116.2)], travel: VAIL_TRAVEL },
  // Ski Cooper (Tennessee Pass), over Fremont Pass and on to US 24
  caf0bd6c118f5974144ef382d4a267f5aefb2366: {
    ...LEADVILLE,
    legs: [...LEADVILLE.legs, { route: "US 24", from: 165, to: 180 }],
  },
  // Dutch Henry (Leadville)
  "5ede6ebf2bd9af0e484fc98ac28adad189d9f44d": LEADVILLE,
  // Monarch
  cbf5bcc5f265cec9368d353e2ab6ecb6c9e41a4c: {
    origin: "Denver",
    legs: [
      { route: "US 285", from: 250.1, to: 126.9 },
      { route: "US 50", from: 216, to: 190.3 },
    ],
    travel: [],
  },
  // Crested Butte
  c7ba44969ddc615ea94968125fc96d9b584c388f: {
    origin: "Denver",
    legs: [...GUNNISON_VIA_MONARCH, { route: "CO 135", from: 0, to: 27.5 }],
    travel: [],
  },
  // Cranor Hill (Gunnison)
  "02af76862bbc9a55d3685f3ef4d42e7a9f08078f": { origin: "Denver", legs: GUNNISON_VIA_MONARCH, travel: [] },
  // Telluride, by Ridgway and the Dallas Divide
  c036edc54d4fe7d4c6f93de5b9f3dcaff34a5a64: {
    origin: "Montrose",
    legs: [
      { route: "US 550", from: 130.2, to: 106 },
      { route: "CO 62", from: 0, to: 23.4 },
      { route: "CO 145", from: 86, to: 71.6 },
    ],
    travel: [],
  },
  // Lee's Ski Hill (Ouray)
  "75955c98ed35f6d8fc77cfebbe3268c7a881e981": { origin: "Montrose", legs: [{ route: "US 550", from: 130.2, to: 98.1 }], travel: [] },
  // Purgatory
  "66ebd7d72089d0697f49126b4fe6bfadbb08f9e0": DURANGO_NORTH(50),
  // Silverton Mountain, Kendall Mountain (over Coal Bank and Molas passes)
  c1e3e5942014417c1872f2bf705b955779841e78: DURANGO_NORTH(74.9),
  e5f4b1bcc8fd4f5b7eb5d83f200efe20530a0a88: DURANGO_NORTH(74.9),
  // Hesperus
  d0b74dba1347b773c1512a6d8b8ce0e5d4dfe299: { origin: "Durango", legs: [{ route: "US 160", from: 86, to: 72 }], travel: [] },
  // Wolf Creek
  "0509d7d69847b7f5da4850cc299a909099d5382f": {
    origin: "Pagosa Springs or South Fork",
    legs: [{ route: "US 160", from: 145.8, to: 186.1 }],
    travel: [],
  },
  // Lake City Ski Hill
  e7ebb3255ce1842cdc7d0aeee4018f5abeaf4b83: {
    origin: "Gunnison",
    legs: [
      { route: "US 50", from: 157, to: 147 },
      { route: "CO 149", from: 117.5, to: 72 },
    ],
    travel: [],
  },
  // Powderhorn (Grand Mesa)
  ad4b81c2172308bc79a3d488e3908f5663a3059e: {
    origin: "Grand Junction",
    legs: [i70(31, 49), { route: "CO 65", from: 0, to: 20 }],
    travel: [],
  },
  // Cuchara
  c926104036fbc68ab48437c3df843c92650ab967: {
    origin: "Walsenburg",
    legs: [
      { route: "US 160", from: 306, to: 291 },
      { route: "CO 12", from: 0, to: 15 },
    ],
    travel: [],
  },
};
