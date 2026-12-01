import type { LatLng } from "./types";

/**
 * Ground truth from CDOT's road network, via COtrip: the road weather
 * stations along the highways (air and pavement temperature, wind, the
 * pavement's state) and the snowplows out working.
 *
 * Pure: `sources/upstream.ts` fetches, this parses. COtrip passes the
 * stations' readings through in the units the stations report — degrees C,
 * meters per second — and the plows' GPS in km/h; everything here comes out
 * in °F and mph.
 */

// ---------------------------------------------------------------------------
// Road weather stations

/** What the pavement is doing, grouped the way it matters to a driver. */
export type SurfaceKind = "dry" | "wet" | "snow" | "ice" | "unknown";

export const SURFACE_KINDS: readonly SurfaceKind[] = ["dry", "wet", "snow", "ice", "unknown"];

/**
 * NTCIP 1204's pavement surface status (essSurfaceStatus), which is what the
 * stations send: the code, what to call it, and how to color it. A "watch"
 * is the sensor saying conditions are right for it, not that it's there.
 */
const SURFACE_STATUS: Record<string, { label: string; kind: SurfaceKind }> = {
  "3": { label: "Dry", kind: "dry" },
  "4": { label: "Damp", kind: "wet" },
  "5": { label: "Wet", kind: "wet" },
  "6": { label: "Wet, treated", kind: "wet" },
  "7": { label: "Ice", kind: "ice" },
  "8": { label: "Ice possible", kind: "ice" },
  "9": { label: "Snow", kind: "snow" },
  "10": { label: "Snow possible", kind: "snow" },
  "11": { label: "Wet", kind: "wet" },
  "12": { label: "Dew", kind: "wet" },
  "13": { label: "Frost", kind: "ice" },
  "14": { label: "Damp", kind: "wet" },
};

export function surfaceStatus(code: string | null): { label: string | null; kind: SurfaceKind } {
  const known = code ? SURFACE_STATUS[code.trim()] : undefined;
  return known ?? { label: null, kind: "unknown" };
}

export interface RoadWeatherStation {
  id: string;
  /** CDOT's public name: "I-70 190.10 Eastbound at Vail Pass Summit". */
  name: string;
  at: LatLng;
  /** ISO, when COtrip last heard from it. */
  updated: string;
  airF: number | null;
  /** The pavement itself — what decides whether it freezes. */
  surfaceF: number | null;
  dewPointF: number | null;
  windMph: number | null;
  gustMph: number | null;
  /** "NW". */
  windFrom: string | null;
  humidity: number | null;
  /** 0–1: how much grip the pavement sensor reckons there is. */
  friction: number | null;
  surface: string | null;
  surfaceKind: SurfaceKind;
  /** "Snow slight" — what the precipitation sensor sees, when it sees something. */
  precipitation: string | null;
}

/** A station that hasn't reported in this long is off the map: one in the feed last spoke in 2023. */
export const STATION_MAX_AGE_MS = 3 * 60 * 60 * 1000;

/** Above this a wind reading is a broken anemometer (one reads 90 m/s — 200 mph — on a calm day). */
const MAX_WIND_MS = 60;

const cToF = (c: number) => Math.round((c * 9) / 5 + 32);
const msToMph = (ms: number) => Math.round(ms * 2.23694);

function reading(sensors: Map<string, string>, type: string): number | null {
  const raw = sensors.get(type);
  if (raw === undefined) return null;
  const n = Number(raw);
  return raw.trim() !== "" && Number.isFinite(n) ? n : null;
}

const word = (s: string | undefined) => (s && !/^(other|error|unknown)$/i.test(s.trim()) ? s.trim() : null);
const sentence = (s: string) => s[0].toUpperCase() + s.slice(1);

function position(v: unknown): LatLng | null {
  if (!Array.isArray(v) || typeof v[0] !== "number" || typeof v[1] !== "number") return null;
  const [lng, lat] = v as number[];
  return Number.isFinite(lat) && Number.isFinite(lng) && !(lat === 0 && lng === 0) ? [lat, lng] : null;
}

/**
 * The `weatherStations` feed: stations that are working and have reported
 * in the last few hours, with whatever readings they have.
 */
export function parseWeatherStations(json: unknown, now: number, maxAgeMs = STATION_MAX_AGE_MS): RoadWeatherStation[] {
  const list = (json as { features?: unknown })?.features;
  if (!Array.isArray(list)) return [];
  const out: RoadWeatherStation[] = [];
  for (const f of list as { geometry?: { coordinates?: unknown }; properties?: Record<string, unknown> }[]) {
    const p = f.properties ?? {};
    const at = position(f.geometry?.coordinates);
    const updated = typeof p.lastUpdated === "string" ? p.lastUpdated : null;
    const age = updated ? now - Date.parse(updated) : NaN;
    if (!at || !updated || !(age <= maxAgeMs)) continue;
    if (p.communicationStatus !== undefined && p.communicationStatus !== "operational") continue;

    // A station can carry two of a sensor (two pavement probes); the first wins.
    const sensors = new Map<string, string>();
    for (const s of Array.isArray(p.sensors) ? (p.sensors as Record<string, unknown>[]) : []) {
      if (typeof s.type === "string" && typeof s.currentReading === "string" && !sensors.has(s.type)) {
        sensors.set(s.type, s.currentReading);
      }
    }
    const c = (type: string) => {
      const v = reading(sensors, type);
      return v === null ? null : cToF(v);
    };
    const wind = (type: string) => {
      const v = reading(sensors, type);
      return v === null || v < 0 || v > MAX_WIND_MS ? null : msToMph(v);
    };
    const friction = reading(sensors, "road surface friction index");
    const humidity = reading(sensors, "humidity");
    const surface = surfaceStatus(sensors.get("road surface status") ?? null);
    const precip = word(sensors.get("precipitation situation"));

    out.push({
      id: String(p.id ?? `${at[0]},${at[1]}`),
      name: (typeof p.publicName === "string" && p.publicName.trim()) || (typeof p.name === "string" ? p.name : "Road weather station"),
      at,
      updated,
      airF: c("temperature"),
      surfaceF: c("road surface temperature"),
      dewPointF: c("dew point"),
      windMph: wind("average wind speed"),
      gustMph: wind("gust wind speed"),
      windFrom: word(sensors.get("average wind direction")),
      humidity: humidity !== null && humidity >= 0 && humidity <= 100 ? Math.round(humidity) : null,
      friction: friction !== null && friction >= 0 && friction <= 1.2 ? Math.min(1, friction) : null,
      surface: surface.label,
      surfaceKind: surface.kind,
      precipitation: precip && !/^no precipitation$/i.test(precip) ? sentence(precip) : null,
    });
  }
  return out;
}

// ---------------------------------------------------------------------------
// Snowplows

export interface Snowplow {
  id: string;
  at: LatLng;
  /** Degrees clockwise from north, or null when the GPS hasn't said. */
  bearing: number | null;
  mph: number | null;
  /** Unix ms of the GPS fix. */
  reportedAt: number;
}

/** A plow whose last fix is older than this has gone quiet — parked, or out of coverage. */
export const PLOW_MAX_AGE_MS = 15 * 60 * 1000;

/** Moving at least this fast (km/h) counts as out working, whatever the status says. */
const MOVING_KMH = 5;

interface AvlRecord {
  avl_location?: {
    vehicle?: { id?: unknown; type?: unknown; sub_type?: unknown };
    position?: { latitude?: unknown; longitude?: unknown; bearing?: unknown; speed?: unknown };
    current_status?: { state?: unknown; info?: unknown };
    source?: { collection_timestamp?: unknown };
  };
}

/**
 * The `snowPlows` feed is CDOT's whole fleet — trucks, loaders, sign
 * trailers, pickups — about 3,500 of them, most parked at the sheds. This
 * keeps the snowplows that are out on the road now: a fresh GPS fix, and
 * driving.
 */
export function parsePlows(json: unknown, now: number, maxAgeMs = PLOW_MAX_AGE_MS): Snowplow[] {
  const list = (json as { features?: unknown })?.features;
  if (!Array.isArray(list)) return [];
  const out: Snowplow[] = [];
  for (const record of list as AvlRecord[]) {
    const avl = record.avl_location;
    if (!avl) continue;
    const type = `${avl.vehicle?.type ?? ""} ${avl.vehicle?.sub_type ?? ""}`;
    if (!/snow\s*plow/i.test(type)) continue;

    const lat = Number(avl.position?.latitude);
    const lng = Number(avl.position?.longitude);
    const seconds = Number(avl.source?.collection_timestamp);
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || (lat === 0 && lng === 0) || !Number.isFinite(seconds)) continue;
    const reportedAt = Math.round(seconds * 1000);
    if (now - reportedAt > maxAgeMs) continue;

    const kmh = typeof avl.position?.speed === "number" && Number.isFinite(avl.position.speed) ? avl.position.speed : null;
    const driving = avl.current_status?.info === "Driving" || (kmh !== null && kmh >= MOVING_KMH);
    if (!driving || avl.current_status?.state === "Inactive") continue;

    const bearing = typeof avl.position?.bearing === "number" && Number.isFinite(avl.position.bearing) ? ((avl.position.bearing % 360) + 360) % 360 : null;
    out.push({
      id: String(avl.vehicle?.id ?? `${lat},${lng}`),
      at: [Math.round(lat * 1e5) / 1e5, Math.round(lng * 1e5) / 1e5],
      bearing,
      mph: kmh === null ? null : Math.round(kmh * 0.621371),
      reportedAt,
    });
  }
  return out;
}

/** "NW" for a bearing in degrees. */
export function compass(bearing: number): string {
  const points = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];
  return points[Math.round((((bearing % 360) + 360) % 360) / 45) % 8];
}

// ---------------------------------------------------------------------------
// What the API routes answer

export interface RoadWeatherData {
  /** False when the server has no COtrip key. */
  enabled: boolean;
  stations: RoadWeatherStation[];
}

export interface PlowsData {
  enabled: boolean;
  plows: Snowplow[];
}
