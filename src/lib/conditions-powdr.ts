/**
 * Powdr resorts (Copper Mountain, Eldora…) serve their sites from a JSON API
 * at `api.<resort>.com/api/v1/dor/`: the day's snow reports, newest first,
 * and every lift and trail with its status.
 */
import {
  arr,
  isObj,
  liftStatus,
  num,
  str,
  type Difficulty,
  type Lift,
  type SnowReport,
  type TerrainStatus,
  type Trail,
} from "./resort-conditions";

export const powdrSnowUrl = (api: string) => `${api}/api/v1/dor/drupal/snow-reports?sort=date&direction=desc`;
export const powdrLiftsUrl = (api: string) => `${api}/api/v1/dor/drupal/lifts`;
export const powdrTrailsUrl = (api: string) => `${api}/api/v1/dor/drupal/trails`;

/** The newest snow report. Throws when there's none. */
export function parsePowdrSnow(json: unknown): SnowReport {
  const report = arr(json).find(isObj);
  if (!report) throw new Error("no snow reports");
  const computed = isObj(report.computed) ? report.computed : {};
  const updated = num(report.updated);
  return {
    // Powdr's reports are prose; there's no one-phrase summary.
    conditions: null,
    overnightIn: num(report.overnight_amount),
    day1In: num(computed["24_hour"]),
    day2In: num(computed["48_hour"]),
    day7In: num(computed["7_day"]),
    baseIn: num(report.base_depth),
    baseHighIn: null,
    seasonIn: num(computed.total),
    updatedAt: updated === null ? null : updated * 1000,
  };
}

const inWinter = (v: { season?: unknown }) => v.season === "winter" || v.season === "all";

const DIFFICULTY: Record<string, Difficulty> = {
  easiest: "green",
  more_difficult: "blue",
  most_difficult: "black",
  extreme: "double-black",
  extreme_terrain: "double-black",
};

/** Ski lifts and trails for the winter. Throws when either list isn't a list. */
export function parsePowdrTerrain(liftsJson: unknown, trailsJson: unknown): TerrainStatus {
  if (!Array.isArray(liftsJson) || !Array.isArray(trailsJson)) throw new Error("lifts or trails isn't a list");
  const lifts: Lift[] = [];
  for (const l of liftsJson) {
    const name = isObj(l) ? str(l.name) : null;
    if (!isObj(l) || !name || !inWinter(l)) continue;
    lifts.push({
      name,
      status: liftStatus(l.status),
      type: str(l.type)?.replace(/_/g, " ") ?? null,
      area: isObj(l.sector) ? str(l.sector.name) : null,
      hours: str(l.hours),
      waitMinutes: num(l.wait_time),
    });
  }

  const trails: Trail[] = [];
  for (const t of trailsJson) {
    const name = isObj(t) ? str(t.name) : null;
    if (!isObj(t) || !name || !inWinter(t) || t.include === false) continue;
    // Cross-country, uphill, biking and hiking routes aren't lift-served runs.
    if (t.type !== "alpine_trail" && t.type !== "terrain_park_trail") continue;
    trails.push({
      name,
      area: (isObj(t.sector) ? str(t.sector.name) : null) ?? "",
      difficulty: t.type === "terrain_park_trail" ? "park" : (DIFFICULTY[String(t.difficulty)] ?? "other"),
      open: liftStatus(t.status) === "open",
      groomed: t.groom_status === "groomed",
    });
  }

  // Each lift and trail carries the time it was last edited, but nothing says
  // when the list as a whole was current, so there's no "as of" to give.
  return { asOf: null, lifts, trails, reported: null };
}
