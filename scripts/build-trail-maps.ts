/**
 * Build `public/trail-maps/<resort id>.json`: the shape of every downhill run
 * and lift at each resort in `TRAIL_MAP_RESORTS`, for the trail map on its
 * Conditions tab.
 *
 * Shapes come from OpenSkiMap's run and lift exports, which are
 * OpenStreetMap data (© OpenStreetMap contributors, ODbL). Resort ids are
 * OpenSkiMap's ski area ids, so a run belongs to a resort when OpenSkiMap
 * lists that area (or one of the resort's `skiAreas`, where the entry names
 * them) among the run's `skiAreas`.
 *
 * The exports are close to a gigabyte, one feature per line, so they're read
 * line by line rather than parsed whole.
 *
 * Rerun before each season, or after adding a resort:
 *
 *   npm run build:trail-maps
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { createInterface } from "node:readline";
import { Readable } from "node:stream";
import type { Feature, FeatureCollection, Geometry, Position } from "geojson";
import { TRAIL_MAP_RESORTS, trailMapSkiAreas, type TrailMapProps } from "../src/lib/trail-map";

const RUNS = "https://tiles.openskimap.org/geojson/runs.geojson";
const LIFTS = "https://tiles.openskimap.org/geojson/lifts.geojson";
const OUT_DIR = "public/trail-maps";

/** Decimal places kept: 5 is about a meter. */
const PRECISION = 5;
const round = (n: number) => Math.round(n * 10 ** PRECISION) / 10 ** PRECISION;

/** Drop elevation and extra precision; drop repeated points that rounding makes. */
function trim(line: Position[]): Position[] {
  const out: Position[] = [];
  for (const [lon, lat] of line) {
    const p = [round(lon), round(lat)];
    const last = out.at(-1);
    if (!last || last[0] !== p[0] || last[1] !== p[1]) out.push(p);
  }
  return out;
}

function trimGeometry(g: Geometry): Geometry | null {
  switch (g.type) {
    case "LineString":
      return { type: "LineString", coordinates: trim(g.coordinates) };
    case "MultiLineString":
      return { type: "MultiLineString", coordinates: g.coordinates.map(trim) };
    case "Polygon":
      return { type: "Polygon", coordinates: g.coordinates.map(trim) };
    case "MultiPolygon":
      return { type: "MultiPolygon", coordinates: g.coordinates.map((p) => p.map(trim)) };
    default:
      return null;
  }
}

type Raw = Feature<Geometry, Record<string, unknown>>;

/** Every feature in an OpenSkiMap export, streamed. */
async function* features(url: string): AsyncGenerator<Raw> {
  const response = await fetch(url, { headers: { "User-Agent": "Outside build-trail-maps (https://github.com/tjones23/Outside)" } });
  if (!response.ok || !response.body) throw new Error(`${url}: HTTP ${response.status}`);
  const lines = createInterface({ input: Readable.fromWeb(response.body as never), crlfDelay: Infinity });
  for await (const raw of lines) {
    const line = raw.trim().replace(/,$/, "");
    if (!line.startsWith('{"type":"Feature"')) continue;
    yield JSON.parse(line) as Raw;
  }
}

function skiAreaIds(p: Record<string, unknown>): string[] {
  const areas = Array.isArray(p.skiAreas) ? p.skiAreas : [];
  return areas
    .map((a) => (a && typeof a === "object" ? (a as { properties?: { id?: unknown } }).properties?.id : null))
    .filter((id): id is string => typeof id === "string");
}

const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);

async function collect(
  url: string,
  /** Ski area id → the resorts drawn from it. */
  wanted: Map<string, string[]>,
  out: Map<string, Feature<Geometry, TrailMapProps>[]>,
  toProps: (p: Record<string, unknown>) => TrailMapProps | null,
): Promise<void> {
  for await (const f of features(url)) {
    const resorts = new Set(skiAreaIds(f.properties ?? {}).flatMap((id) => wanted.get(id) ?? []));
    if (resorts.size === 0 || !f.geometry) continue;
    const props = toProps(f.properties ?? {});
    const geometry = trimGeometry(f.geometry);
    if (!props || !geometry) continue;
    for (const id of resorts) out.get(id)!.push({ type: "Feature", geometry, properties: props });
  }
}

async function main(): Promise<void> {
  const wanted = new Map<string, string[]>();
  for (const resort of TRAIL_MAP_RESORTS) {
    for (const area of trailMapSkiAreas(resort)) wanted.set(area, [...(wanted.get(area) ?? []), resort]);
  }
  const out = new Map(TRAIL_MAP_RESORTS.map((id) => [id, [] as Feature<Geometry, TrailMapProps>[]]));

  await collect(RUNS, wanted, out, (p) => {
    const uses = Array.isArray(p.uses) ? p.uses : [];
    if (!uses.includes("downhill") || p.status !== "operating") return null;
    return { kind: "run", name: str(p.name), difficulty: str(p.difficulty) };
  });
  await collect(LIFTS, wanted, out, (p) => {
    if (p.status !== "operating") return null;
    return { kind: "lift", name: str(p.name), difficulty: null };
  });

  mkdirSync(OUT_DIR, { recursive: true });
  for (const [id, list] of out) {
    if (list.length === 0) throw new Error(`No runs or lifts found for ski area ${id}`);
    // Lifts last, so they draw over the runs they cross.
    list.sort((a, b) => Number(a.properties.kind === "lift") - Number(b.properties.kind === "lift"));
    const fc: FeatureCollection<Geometry, TrailMapProps> = { type: "FeatureCollection", features: list };
    writeFileSync(`${OUT_DIR}/${id}.json`, JSON.stringify(fc) + "\n");
    const runs = list.filter((f) => f.properties.kind === "run").length;
    console.log(`${id}: ${runs} runs, ${list.length - runs} lifts`);
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
