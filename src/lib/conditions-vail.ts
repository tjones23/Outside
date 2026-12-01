/**
 * Vail Resorts sites (Keystone, Breckenridge, Vail, Crested Butte…) render
 * each conditions page with its data inlined as `FR.<name> = {...};` in a
 * script tag: the snow report page carries `FR.snowReportData`, the terrain
 * page `FR.TerrainStatusFeed`. Reading those is far steadier than scraping
 * the markup they're drawn into.
 */
import {
  arr,
  hour24,
  hoursText,
  isObj,
  isoTime,
  monthIndex,
  num,
  str,
  type Difficulty,
  type Lift,
  type LiftStatus,
  type Obj,
  type SnowReport,
  type TerrainStatus,
  type Trail,
} from "./resort-conditions";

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

const US_ZONES: Record<string, number> = {
  EST: -5, EDT: -4, CST: -6, CDT: -5, MST: -7, MDT: -6, PST: -8, PDT: -7, AKST: -9, AKDT: -8, HST: -10,
};

/** "Updated December 01, 2026 at 5:58 AM MST" → epoch ms, or null. */
export function parseUpdatedText(text: string): number | null {
  const m = /([A-Za-z]+)\s+(\d{1,2}),\s*(\d{4})\s+at\s+(\d{1,2}):(\d{2})\s*([AP]M)\s+([A-Z]{3,4})/i.exec(text);
  if (!m) return null;
  const month = monthIndex(m[1]);
  const offset = US_ZONES[m[7].toUpperCase()];
  if (month < 0 || offset === undefined) return null;
  const [hour, minute] = hour24(m[4], m[5], m[6]);
  return Date.UTC(Number(m[3]), month, Number(m[2]), hour - offset, minute);
}

const inches = (v: unknown) => num(isObj(v) ? v.Inches : v);

/** The snow report page → its report. Throws when the page doesn't carry one. */
export function parseSnowReport(html: string): SnowReport {
  const data = inlineData(html, "snowReportData").find(isObj);
  if (!data) throw new Error("no snow report data on the page");
  const updated = str(data.LastUpdatedText);
  return {
    conditions: str(data.OverallSnowConditions),
    overnightIn: inches(data.OvernightSnowfall),
    day1In: inches(data.TwentyFourHourSnowfall),
    day2In: inches(data.FortyEightHourSnowfall),
    day7In: inches(data.SevenDaySnowfall),
    baseIn: inches(data.BaseDepth),
    baseHighIn: null,
    seasonIn: inches(data.CurrentSeason),
    updatedAt: updated ? parseUpdatedText(updated) : null,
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
  const ms = typeof v === "string" ? /\/Date\((-?\d+)/.exec(v) : null;
  return ms ? Number(ms[1]) : isoTime(v);
}

function parseLift(v: unknown): Lift | null {
  if (!isObj(v)) return null;
  const name = str(v.Name);
  if (!name) return null;
  return {
    name,
    // An unknown status is shown as closed rather than guessed open.
    status: LIFT_STATUS[key(v.Status)] ?? "closed",
    type: str(v.Type),
    area: str(v.Mountain),
    hours: hoursText(v.OpenTime, v.CloseTime),
    waitMinutes: num(v.WaitTimeInMinutes),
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

  const areas = arr(feed.GroomingAreas).filter(isObj);
  const trails: Trail[] = [];
  for (const area of areas) {
    const areaName = str(area.Name) ?? "";
    for (const t of arr(area.Trails)) {
      const name = isObj(t) ? str(t.Name) : null;
      if (!isObj(t) || !name) continue;
      trails.push({
        name,
        area: areaName,
        difficulty: DIFFICULTY[key(t.Difficulty)] ?? "other",
        open: t.IsOpen === true,
        groomed: t.IsGroomed === true,
      });
    }
  }

  // The feed lists lifts once at the top, and again under their areas.
  const topLifts = Array.isArray(feed.Lifts) ? feed.Lifts : areas.flatMap((a) => arr(a.Lifts));
  const lifts = topLifts.map(parseLift).filter((l): l is Lift => l !== null);

  return { asOf: feedDate(feed.Date), lifts, trails, reported: null };
}
