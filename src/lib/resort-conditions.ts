/**
 * A resort's own snow report and lift and trail status, read from its website.
 *
 * Keystone runs on Vail Resorts' site platform, which renders each conditions
 * page with its data inlined as `FR.<name> = {...};` in a script tag — the
 * snow report page carries `FR.snowReportData`, the terrain page
 * `FR.TerrainStatusFeed`. Reading those is far steadier than scraping the
 * markup they're drawn into. Every Vail resort site has the same two pages at
 * the same paths, so another one is a single entry in `CONDITIONS_SITES`.
 */

export interface ConditionsSite {
  /** The resort's id in `public/resorts.json`. */
  resortId: string;
  name: string;
  /** Site root, no trailing slash. */
  origin: string;
}

export const CONDITIONS_SITES: ConditionsSite[] = [
  { resortId: "7d855b81e131f7cb7bdbc7b55e47a18d3ccb5e67", name: "Keystone", origin: "https://www.keystoneresort.com" },
];

export function conditionsSite(resortId: string): ConditionsSite | null {
  return CONDITIONS_SITES.find((s) => s.resortId === resortId) ?? null;
}

export const snowReportUrl = (site: ConditionsSite) =>
  `${site.origin}/the-mountain/mountain-conditions/snow-and-weather-report.aspx`;
export const terrainUrl = (site: ConditionsSite) =>
  `${site.origin}/the-mountain/mountain-conditions/terrain-and-lift-status.aspx`;

export interface SnowReport {
  /** The resort's one-phrase summary: "Packed Powder", "Early Season"… */
  conditions: string | null;
  overnightIn: number | null;
  day1In: number | null;
  day2In: number | null;
  day7In: number | null;
  baseIn: number | null;
  seasonIn: number | null;
  /** When the resort last updated the report, epoch ms, if its stamp could be read. */
  updatedAt: number | null;
  /** The stamp as the resort wrote it. */
  updatedText: string | null;
}

export type LiftStatus = "open" | "hold" | "scheduled" | "closed";

export interface Lift {
  name: string;
  status: LiftStatus;
  /** "six", "quad", "gondola", "conveyor"… as the resort labels it. */
  type: string | null;
  /** Its mountain or area. */
  area: string | null;
  /** "09:00", local time. */
  opens: string | null;
  closes: string | null;
  waitMinutes: number | null;
}

export type Difficulty = "green" | "blue" | "black" | "double-black" | "park" | "other";

export interface Trail {
  name: string;
  area: string;
  difficulty: Difficulty;
  open: boolean;
  groomed: boolean;
}

export interface TerrainStatus {
  /** When the resort's feed was generated, epoch ms. */
  asOf: number | null;
  lifts: Lift[];
  trails: Trail[];
}

export interface ResortConditions {
  resortId: string;
  name: string;
  snowReportUrl: string;
  terrainUrl: string;
  /** Null when that page couldn't be loaded or read this time; the other may still be here. */
  snow: SnowReport | null;
  terrain: TerrainStatus | null;
  /** What went wrong with a missing half. */
  errors: string[];
}

/**
 * The value of every `FR.<name> = <json>` in a page, in order. Walks the
 * braces rather than matching to `;`, since the JSON holds semicolons.
 */
export function inlineData(html: string, name: string): unknown[] {
  const out: unknown[] = [];
  const re = new RegExp(`FR\\.${name}\\s*=\\s*(?=[{[])`, "g");
  for (let m = re.exec(html); m; m = re.exec(html)) {
    const start = re.lastIndex;
    let depth = 0;
    let inString = false;
    let escaped = false;
    let end = -1;
    for (let i = start; i < html.length; i++) {
      const c = html[i];
      if (inString) {
        if (escaped) escaped = false;
        else if (c === "\\") escaped = true;
        else if (c === '"') inString = false;
      } else if (c === '"') inString = true;
      else if (c === "{" || c === "[") depth++;
      else if (c === "}" || c === "]") {
        depth--;
        if (depth === 0) {
          end = i + 1;
          break;
        }
      }
    }
    if (end < 0) break;
    try {
      out.push(JSON.parse(html.slice(start, end)));
    } catch {
      // A script that only looks like data; skip it.
    }
    re.lastIndex = end;
  }
  return out;
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);

/** "18" → 18; "", "--", missing → null. */
function inches(v: unknown): number | null {
  const raw = isObj(v) ? v.Inches : v;
  const n = typeof raw === "number" ? raw : typeof raw === "string" ? Number.parseFloat(raw) : Number.NaN;
  return Number.isFinite(n) ? n : null;
}

const US_ZONES: Record<string, number> = {
  EST: -5, EDT: -4, CST: -6, CDT: -5, MST: -7, MDT: -6, PST: -8, PDT: -7, AKST: -9, AKDT: -8, HST: -10,
};
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

/** "Updated December 01, 2026 at 5:58 AM MST" → epoch ms, or null. */
export function parseUpdatedText(text: string): number | null {
  const m = /([A-Za-z]+)\s+(\d{1,2}),\s*(\d{4})\s+at\s+(\d{1,2}):(\d{2})\s*([AP]M)\s+([A-Z]{3,4})/i.exec(text);
  if (!m) return null;
  const month = MONTHS.indexOf(m[1].slice(0, 3).toLowerCase());
  const offset = US_ZONES[m[7].toUpperCase()];
  if (month < 0 || offset === undefined) return null;
  let hour = Number(m[4]) % 12;
  if (m[6].toUpperCase() === "PM") hour += 12;
  return Date.UTC(Number(m[3]), month, Number(m[2]), hour - offset, Number(m[5]));
}

/** The snow report page → its report. Throws when the page doesn't carry one. */
export function parseSnowReport(html: string): SnowReport {
  const data = inlineData(html, "snowReportData").find(isObj);
  if (!data) throw new Error("no snow report data on the page");
  const updatedText = str(data.LastUpdatedText);
  return {
    conditions: str(data.OverallSnowConditions),
    overnightIn: inches(data.OvernightSnowfall),
    day1In: inches(data.TwentyFourHourSnowfall),
    day2In: inches(data.FortyEightHourSnowfall),
    day7In: inches(data.SevenDaySnowfall),
    baseIn: inches(data.BaseDepth),
    seasonIn: inches(data.CurrentSeason),
    updatedAt: updatedText ? parseUpdatedText(updatedText) : null,
    updatedText,
  };
}

// The page inlines the feed twice: once with enums as numbers, once as names.
// Both are understood, so it doesn't matter which survives a redesign. The
// numbers follow the order of the page's own `FR.LiftStatusFilters` and
// `FR.RunFilters`.
const LIFT_STATUS: Record<string, LiftStatus> = {
  open: "open",
  onhold: "hold",
  hold: "hold",
  scheduled: "scheduled",
  closed: "closed",
  "0": "closed",
  "1": "open",
  "2": "hold",
  "3": "scheduled",
};
const DIFFICULTY: Record<string, Difficulty> = {
  green: "green",
  blue: "blue",
  black: "black",
  doubleblack: "double-black",
  terrainpark: "park",
  "1": "green",
  "2": "blue",
  "3": "black",
  "4": "double-black",
  "5": "park",
};
const key = (v: unknown) => String(v ?? "").replace(/[\s_-]/g, "").toLowerCase();

/** "2026-12-01T08:37:15.9765632-07:00" or "/Date(1796139435976)/" → epoch ms. */
function feedDate(v: unknown): number | null {
  if (typeof v !== "string") return null;
  const ms = /\/Date\((-?\d+)/.exec(v);
  if (ms) return Number(ms[1]);
  // Trim .NET's seven fractional digits to the three Date.parse is sure to take.
  const t = Date.parse(v.replace(/(\.\d{3})\d+/, "$1"));
  return Number.isFinite(t) ? t : null;
}

function parseLift(v: unknown): Lift | null {
  if (!isObj(v)) return null;
  const name = str(v.Name);
  if (!name) return null;
  const wait = v.WaitTimeInMinutes;
  return {
    name,
    // An unknown status is shown as closed rather than guessed open.
    status: LIFT_STATUS[key(v.Status)] ?? "closed",
    type: str(v.Type),
    area: str(v.Mountain),
    opens: str(v.OpenTime),
    closes: str(v.CloseTime),
    waitMinutes: typeof wait === "number" && Number.isFinite(wait) ? wait : null,
  };
}

/** The terrain page → every lift and trail. Throws when the page doesn't carry the feed. */
export function parseTerrainStatus(html: string): TerrainStatus {
  const feeds = inlineData(html, "TerrainStatusFeed").filter(
    (f): f is Obj => isObj(f) && Array.isArray(f.GroomingAreas) && f.IsSuccessful !== false,
  );
  // Prefer the copy with named enums: it's the one the page itself draws from.
  const feed = feeds.find((f) => typeof f.Date === "string" && !f.Date.startsWith("/Date")) ?? feeds[0];
  if (!feed) throw new Error("no terrain status feed on the page");

  const areas = (feed.GroomingAreas as unknown[]).filter(isObj);
  const trails: Trail[] = [];
  for (const area of areas) {
    const areaName = str(area.Name) ?? "";
    for (const t of Array.isArray(area.Trails) ? area.Trails : []) {
      if (!isObj(t) || !str(t.Name)) continue;
      trails.push({
        name: str(t.Name)!,
        area: areaName,
        difficulty: DIFFICULTY[key(t.Difficulty)] ?? "other",
        open: t.IsOpen === true,
        groomed: t.IsGroomed === true,
      });
    }
  }

  // The feed lists lifts once at the top, and again under their areas.
  const topLifts = Array.isArray(feed.Lifts) ? feed.Lifts : areas.flatMap((a) => (Array.isArray(a.Lifts) ? a.Lifts : []));
  const lifts = topLifts.map(parseLift).filter((l): l is Lift => l !== null);

  return { asOf: feedDate(feed.Date), lifts, trails };
}

export interface TerrainCounts {
  liftsOpen: number;
  lifts: number;
  trailsOpen: number;
  trails: number;
  groomed: number;
}

export function terrainCounts(t: TerrainStatus): TerrainCounts {
  return {
    liftsOpen: t.lifts.filter((l) => l.status === "open").length,
    lifts: t.lifts.length,
    trailsOpen: t.trails.filter((r) => r.open).length,
    trails: t.trails.length,
    groomed: t.trails.filter((r) => r.open && r.groomed).length,
  };
}
