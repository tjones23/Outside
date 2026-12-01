/**
 * A resort's own snow report and lift and trail status, read from what its
 * website reads.
 *
 * Resorts run on a handful of platforms, each with its own source; every
 * source is read into the same `ResortConditions`. The parsers live beside
 * this file, one per platform (`conditions-*.ts`):
 *
 * - **vail** — Vail Resorts sites inline their data as `FR.<name> = {...};`
 *   in the snow report and terrain pages.
 * - **powdr** — Powdr resorts' sites read a JSON API at `api.<resort>.com`.
 * - **mtnpowder** — Alterra and other resorts' pages load a MountainNews feed
 *   with a read-only token from a public config on `v4.mtnfeed.com`.
 * - **aspen** — Aspen Snowmass's own per-mountain JSON feeds.
 * - **telluride** — Telluride's server-rendered snow report page.
 * - **loveland** — Loveland's server-rendered snow report and trail report pages.
 * - **powderhorn** — Powderhorn's server-rendered conditions page.
 * - **wolfcreek** — Wolf Creek's server-rendered snow report.
 *
 * Adding a resort on a known platform is one entry in `CONDITIONS_SITES`.
 */

export type ConditionsSource =
  | {
      kind: "vail";
      /** Site root, no trailing slash. */
      origin: string;
      /** Page paths, where a resort's differ from Vail's usual ones. */
      snowPath?: string;
      terrainPath?: string;
    }
  | { kind: "powdr"; /** API root, e.g. "https://api.eldora.com". */ api: string }
  | { kind: "mtnpowder"; /** The resort's config name on v4.mtnfeed.com, e.g. "winter-park". */ feed: string }
  | { kind: "aspen"; /** Aspen Snowmass's name for the mountain in its feeds. */ mountain: string }
  | { kind: "telluride" }
  | { kind: "loveland" }
  | { kind: "powderhorn" }
  | { kind: "wolfcreek" };

export interface ConditionsSite {
  /** The resort's id in `public/resorts.json`. */
  resortId: string;
  name: string;
  /** IANA zone the resort writes its times in. */
  timeZone: string;
  source: ConditionsSource;
  /** The resort's own pages, for people: its snow report, and lift and trail status when separate. */
  snowReportUrl: string;
  terrainUrl: string;
}

const DENVER = "America/Denver";
const VAIL_SNOW = "/the-mountain/mountain-conditions/snow-and-weather-report.aspx";
const VAIL_TERRAIN = "/the-mountain/mountain-conditions/terrain-and-lift-status.aspx";

function vail(resortId: string, name: string, origin: string, snowPath = VAIL_SNOW, terrainPath = VAIL_TERRAIN): ConditionsSite {
  return {
    resortId,
    name,
    timeZone: DENVER,
    source: { kind: "vail", origin, snowPath, terrainPath },
    snowReportUrl: `${origin}${snowPath}`,
    terrainUrl: `${origin}${terrainPath}`,
  };
}

function powdr(resortId: string, name: string, domain: string, snowPath: string, terrainPath: string): ConditionsSite {
  return {
    resortId,
    name,
    timeZone: DENVER,
    source: { kind: "powdr", api: `https://api.${domain}` },
    snowReportUrl: `https://www.${domain}${snowPath}`,
    terrainUrl: `https://www.${domain}${terrainPath}`,
  };
}

function mtnpowder(resortId: string, name: string, feed: string, page: string): ConditionsSite {
  return { resortId, name, timeZone: DENVER, source: { kind: "mtnpowder", feed }, snowReportUrl: page, terrainUrl: page };
}

function aspen(resortId: string, name: string, mountain: string, slug: string): ConditionsSite {
  const page = `https://www.aspensnowmass.com/four-mountains/${slug}/snow-and-grooming-report`;
  return { resortId, name, timeZone: DENVER, source: { kind: "aspen", mountain }, snowReportUrl: page, terrainUrl: page };
}

export const CONDITIONS_SITES: ConditionsSite[] = [
  vail("7d855b81e131f7cb7bdbc7b55e47a18d3ccb5e67", "Keystone", "https://www.keystoneresort.com"),
  vail("e1eb4ed2f10fc217647fa66ff48d640814d0c4f7", "Breckenridge", "https://www.breckenridge.com"),
  vail("88a22ba23468cf120025366ef40f004c9043546e", "Vail", "https://www.vail.com"),
  vail("7017f6efbc9eec1b154159dc64b3c62edad86e57", "Beaver Creek", "https://www.beavercreek.com"),
  vail(
    "c7ba44969ddc615ea94968125fc96d9b584c388f",
    "Crested Butte",
    "https://www.skicb.com",
    "/the-mountain/mountain-conditions/weather-report.aspx",
    "/the-mountain/mountain-conditions/lift-and-terrain-status.aspx",
  ),
  powdr(
    "0bab3102857cf4c7243d3db844c283a24413fa28",
    "Copper Mountain",
    "coppercolorado.com",
    "/the-mountain/conditions-weather/snow-report/",
    "/the-mountain/trail-lift-info/winter-trail-report/",
  ),
  powdr(
    "1f25a1eacb8cc9814282d91ae00fd9af7a533d0e",
    "Eldora",
    "eldora.com",
    "/the-mountain/current-conditions/snow-report-weather/",
    "/the-mountain/current-conditions/trail-lift-status/",
  ),
  mtnpowder(
    "eac3283b22abc1d56081b11e2c4867209961f982",
    "Winter Park",
    "winter-park",
    "https://www.winterparkresort.com/the-mountain/mountain-report",
  ),
  mtnpowder(
    "1b452491f464540026e80e10ab6d7290b414c1f6",
    "Steamboat",
    "steamboat",
    "https://www.steamboat.com/the-mountain/mountain-report",
  ),
  mtnpowder(
    "1e281ff389476a82150ad7ef7be5f1ea48edd5e5",
    "Arapahoe Basin",
    "arapahoe-basin",
    "https://www.arapahoebasin.com/snow-report/",
  ),
  aspen("2a2d5ad1138c3aac0abe644e073bee96589412d4", "Aspen Mountain", "AspenMountain", "aspen-mountain"),
  aspen("ab35349ba4e03d734a486561e99d5be0b772449f", "Snowmass", "Snowmass", "snowmass"),
  {
    resortId: "c036edc54d4fe7d4c6f93de5b9f3dcaff34a5a64",
    name: "Telluride",
    timeZone: DENVER,
    source: { kind: "telluride" },
    snowReportUrl: "https://tellurideskiresort.com/snow-report/",
    terrainUrl: "https://tellurideskiresort.com/snow-report/",
  },
  {
    resortId: "ad4b81c2172308bc79a3d488e3908f5663a3059e",
    name: "Powderhorn",
    timeZone: DENVER,
    source: { kind: "powderhorn" },
    snowReportUrl: "https://www.powderhorn.com/conditions/",
    terrainUrl: "https://www.powderhorn.com/conditions/",
  },
  {
    resortId: "0509d7d69847b7f5da4850cc299a909099d5382f",
    name: "Wolf Creek",
    timeZone: DENVER,
    source: { kind: "wolfcreek" },
    snowReportUrl: "https://wolfcreekski.com/wcs-snow-report/",
    terrainUrl: "https://wolfcreekski.com/wcs-snow-report/",
  },
  // Loveland Valley is Loveland's beginner area, listed apart in the resort
  // list; one report covers both.
  ...["1dd2321e1ddaeaba8ad3d040cd145bd2ad08c028", "e0538ef0f9aa7a9d8b5f5efbb289419018cb0ebc"].map(
    (resortId): ConditionsSite => ({
      resortId,
      name: "Loveland",
      timeZone: DENVER,
      source: { kind: "loveland" },
      snowReportUrl: "https://skiloveland.com/snow-report/",
      terrainUrl: "https://skiloveland.com/trail-lift-report/",
    }),
  ),
];

export function conditionsSite(resortId: string): ConditionsSite | null {
  return CONDITIONS_SITES.find((s) => s.resortId === resortId) ?? null;
}

export interface SnowReport {
  /** The resort's one-phrase summary: "Packed Powder", "Early Season"… */
  conditions: string | null;
  overnightIn: number | null;
  day1In: number | null;
  day2In: number | null;
  day7In: number | null;
  /** Base depth; the low end where the resort reports a range. */
  baseIn: number | null;
  /** The high end of a base range ("9 - 18"), else null. */
  baseHighIn: number | null;
  seasonIn: number | null;
  /** When the resort last updated the report, epoch ms, if its stamp could be read. */
  updatedAt: number | null;
}

export type LiftStatus = "open" | "hold" | "scheduled" | "closed";

export interface Lift {
  name: string;
  status: LiftStatus;
  /** "six", "quad", "gondola", "conveyor"… as the resort labels it. */
  type: string | null;
  /** Its mountain or area. */
  area: string | null;
  /** Today's hours as the resort gives them, resort-local: "9:00 AM–4:00 PM". */
  hours: string | null;
  waitMinutes: number | null;
}

export type Difficulty = "green" | "blue" | "blue-black" | "black" | "double-black" | "park" | "other";

export interface Trail {
  name: string;
  area: string;
  difficulty: Difficulty;
  open: boolean;
  groomed: boolean;
}

export interface TerrainStatus {
  /** When the resort's status was generated, epoch ms. */
  asOf: number | null;
  /** Empty where the resort only publishes counts (Aspen). */
  lifts: Lift[];
  trails: Trail[];
  /**
   * The resort's own open/total counts, where it publishes them; preferred
   * over counting the lists. A total is null where the resort doesn't give
   * one, and trail counts are null where it gives lifts only.
   */
  reported: { liftsOpen: number; lifts: number | null; trailsOpen: number | null; trails: number | null } | null;
  /** How much terrain is open, 0–100, where the resort reports that rather than runs (Wolf Creek). */
  openPercent?: number | null;
}

export interface ResortConditions {
  resortId: string;
  name: string;
  snowReportUrl: string;
  terrainUrl: string;
  /** Null when that half couldn't be loaded or read this time; the other may still be here. */
  snow: SnowReport | null;
  terrain: TerrainStatus | null;
  /** What went wrong with a missing half. */
  errors: string[];
}

/** "18″", or "9–18″" for a range; "—" when there's no base. */
export function baseText(snow: SnowReport): string {
  if (snow.baseIn === null) return "—";
  const lo = Math.round(snow.baseIn);
  return snow.baseHighIn !== null && snow.baseHighIn !== snow.baseIn ? `${lo}–${Math.round(snow.baseHighIn)}″` : `${lo}″`;
}

export interface TerrainCounts {
  liftsOpen: number;
  /** Null when the resort gives how many run but not how many it has. */
  lifts: number | null;
  /** Null when the resort reports neither runs nor counts (it may give `openPercent`). */
  trailsOpen: number | null;
  trails: number | null;
  groomed: number;
}

export function terrainCounts(t: TerrainStatus): TerrainCounts {
  const groomed = t.trails.filter((r) => r.open && r.groomed).length;
  const r = t.reported;
  const listed = t.trails.length > 0;
  return {
    liftsOpen: r ? r.liftsOpen : t.lifts.filter((l) => l.status === "open").length,
    lifts: r ? r.lifts : t.lifts.length,
    trailsOpen: r?.trailsOpen ?? (listed ? t.trails.filter((x) => x.open).length : null),
    trails: r?.trails ?? (listed ? t.trails.length : null),
    groomed,
  };
}

// ---- Helpers the platform parsers share ----

export type Obj = Record<string, unknown>;
export const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
export const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

/** A trimmed, non-empty string; resorts' "--" placeholders count as empty. */
export function str(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const s = v.trim();
  return s && s !== "--" ? s : null;
}

/** 18, "18", "18\"" → 18; "", "--", missing → null. */
export function num(v: unknown): number | null {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (typeof v !== "string") return null;
  const n = Number.parseFloat(v.replace(/[^\d.-]/g, ""));
  return Number.isFinite(n) ? n : null;
}

/** "9 - 18" → [9, 18]; "18" → [18, null]. */
export function range(v: unknown): [number | null, number | null] {
  if (typeof v === "string") {
    const m = /(\d+(?:\.\d+)?)\s*[-–]\s*(\d+(?:\.\d+)?)/.exec(v);
    if (m) return [Number(m[1]), Number(m[2])];
  }
  return [num(v), null];
}

/** The UTC offset of `timeZone` at `ms`, in ms. */
function zoneOffset(ms: number, timeZone: string): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(ms);
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  return Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"), get("second")) - (ms - (ms % 1000));
}

/** A wall-clock time in `timeZone` → epoch ms, daylight time and all. */
export function zonedTime(
  year: number,
  monthIndex: number,
  day: number,
  hour: number,
  minute: number,
  timeZone: string,
): number {
  const wall = Date.UTC(year, monthIndex, day, hour, minute);
  const first = wall - zoneOffset(wall, timeZone);
  return wall - zoneOffset(first, timeZone);
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
export const monthIndex = (name: string) => MONTHS.indexOf(name.slice(0, 3).toLowerCase());

/** "5:58", "PM" → 17, 58. */
export function hour24(h: string, m: string, ampm: string): [number, number] {
  let hour = Number(h) % 12;
  if (ampm.toLowerCase().startsWith("p")) hour += 12;
  return [hour, Number(m)];
}

/** "2026-12-01T09:14:22-0700", "2026-12-01T08:37:15.9765632-07:00" → epoch ms. */
export function isoTime(v: unknown): number | null {
  if (typeof v !== "string") return null;
  const fixed = v.replace(/(\.\d{3})\d+/, "$1").replace(/([+-]\d{2})(\d{2})$/, "$1:$2");
  const t = Date.parse(fixed);
  return Number.isFinite(t) ? t : null;
}

/** "9:00am", "9:00 AM", "09:00" → "9:00 AM"; anything else as given. */
export function clockText(v: string): string {
  const m = /^(\d{1,2}):(\d{2})\s*([ap])\.?m?\.?$/i.exec(v.trim());
  if (m) return `${Number(m[1])}:${m[2]} ${m[3].toUpperCase()}M`;
  const h24 = /^(\d{1,2}):(\d{2})$/.exec(v.trim());
  if (h24) {
    const h = Number(h24[1]);
    return `${h % 12 || 12}:${h24[2]} ${h < 12 ? "AM" : "PM"}`;
  }
  return v.trim();
}

/** Open and close → "9:00 AM–4:00 PM", or null when either is missing or says closed. */
export function hoursText(open: unknown, close: unknown): string | null {
  const o = str(open);
  const c = str(close);
  if (!o || !c || /closed/i.test(o) || /closed/i.test(c)) return null;
  return `${clockText(o)}–${clockText(c)}`;
}

/**
 * A status word → a lift status. Ski-school-only counts as closed (not open
 * to the public); anything unknown is shown closed rather than guessed open.
 */
export function liftStatus(v: unknown): LiftStatus {
  const s = String(v ?? "").toLowerCase().replace(/[\s-]/g, "_");
  if (s.includes("school")) return "closed";
  if (s.includes("hold")) return "hold";
  if (s.startsWith("open") || s.endsWith("_open")) return "open";
  if (s.includes("schedul") || s.includes("expected") || s.includes("delayed")) return "scheduled";
  return "closed";
}

/** The weekday name ("Tuesday") in `timeZone` at `ms`. */
export function weekday(ms: number, timeZone: string): string {
  return new Intl.DateTimeFormat("en-US", { timeZone, weekday: "long" }).format(ms);
}

/** Basic HTML entities and tags out of a scraped string. */
export function htmlText(s: string): string {
  return s
    .replace(/<[^>]*>/g, "")
    .replace(/&#(\d+);/g, (_, n: string) => String.fromCodePoint(Number(n)))
    .replace(/&#x([\da-f]+);/gi, (_, n: string) => String.fromCodePoint(Number.parseInt(n, 16)))
    .replace(/&nbsp;/g, " ")
    .replace(/&quot;/g, '"')
    .replace(/&#039;|&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();
}
