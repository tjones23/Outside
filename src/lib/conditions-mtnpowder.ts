/**
 * MountainNews's feed (`mtnpowder.com/feed/v3.json`), behind Winter Park's,
 * Steamboat's and Arapahoe Basin's mountain reports.
 *
 * Each resort's page first loads a public config from `v4.mtnfeed.com`
 * naming its feed ids and a read-only token, then the feed. Outside does the
 * same, reading the config each time rather than keeping a copy of the
 * token, so it follows the resort if the token changes.
 */
import {
  arr,
  hoursText,
  isObj,
  isoTime,
  liftStatus,
  num,
  range,
  str,
  weekday,
  type Difficulty,
  type Lift,
  type Obj,
  type SnowReport,
  type TerrainStatus,
  type Trail,
} from "./resort-conditions";

export const mtnfeedConfigUrl = (feed: string) => `https://v4.mtnfeed.com/resorts/${encodeURIComponent(feed)}.json`;

export interface MtnfeedConfig {
  token: string;
  resortIds: number[];
}

export function parseMtnfeedConfig(json: unknown): MtnfeedConfig {
  const token = isObj(json) ? str(json.bearerToken) : null;
  const ids = isObj(json) ? arr(json.resortIds).filter((n): n is number => Number.isInteger(n)) : [];
  if (!token || ids.length === 0) throw new Error("no feed token or resort ids in the config");
  return { token, resortIds: ids };
}

export function mtnpowderFeedUrl(config: MtnfeedConfig): string {
  const ids = config.resortIds.map((id) => `resortId%5B%5D=${id}`).join("&");
  return `https://mtnpowder.com/feed/v3.json?bearer_token=${encodeURIComponent(config.token)}&${ids}`;
}

function resort(json: unknown): Obj {
  const r = isObj(json) ? arr(json.Resorts).find(isObj) : undefined;
  if (!r) throw new Error("no resort in the feed");
  return r;
}

/** The feed's snow report. Throws when it has none. */
export function parseMtnpowderSnow(json: unknown): SnowReport {
  const report = resort(json).SnowReport;
  if (!isObj(report)) throw new Error("no snow report in the feed");
  const all = isObj(report.AllMountain) ? report.AllMountain : {};
  const mid = isObj(report.MidMountainArea) ? report.MidMountainArea : {};
  const [baseIn, baseHighIn] = range(report.SnowBaseRangeIn);
  return {
    conditions: str(report.BaseConditions),
    overnightIn: num(all.SinceLiftsClosedIn) ?? num(mid.SinceLiftsClosedIn),
    day1In: num(all.Last24HoursIn) ?? num(mid.Last24HoursIn),
    day2In: num(all.Last48HoursIn) ?? num(mid.Last48HoursIn),
    day7In: num(all.Last7DaysIn) ?? num(mid.Last7DaysIn),
    baseIn: baseIn ?? num(mid.BaseIn),
    baseHighIn,
    seasonIn: num(report.SeasonTotalIn),
    updatedAt: isoTime(report.LastUpdate),
  };
}

const ICON: Record<string, Difficulty> = {
  greencircle: "green",
  bluesquare: "blue",
  blueblacksquare: "blue-black",
  blackdiamond: "black",
  doubleblackdiamond: "double-black",
  extremeterrain: "double-black",
  park: "park",
};

/** Every lift and ski run, today's hours read in the resort's zone. Throws when the feed has no areas. */
export function parseMtnpowderTerrain(json: unknown, now: number, timeZone: string): TerrainStatus {
  const r = resort(json);
  const areas = arr(r.MountainAreas).filter(isObj);
  if (areas.length === 0) throw new Error("no mountain areas in the feed");
  const today = weekday(now, timeZone);

  const lifts: Lift[] = [];
  const trails: Trail[] = [];
  for (const area of areas) {
    const areaName = str(area.Name) ?? "";
    for (const l of arr(area.Lifts)) {
      const name = isObj(l) ? str(l.Name) : null;
      if (!isObj(l) || !name) continue;
      const hours = isObj(l.Hours) && isObj(l.Hours[today]) ? l.Hours[today] : {};
      lifts.push({
        name,
        status: liftStatus(l.StatusEnglish ?? l.Status),
        type: str(l.LiftType),
        area: str(l.MountainAreaName) ?? areaName,
        hours: hoursText(hours.Open, hours.Close),
        waitMinutes: num(l.WaitTime),
      });
    }
    for (const t of arr(area.Trails)) {
      const name = isObj(t) ? str(t.Name) : null;
      if (!isObj(t) || !name) continue;
      const icon = String(t.TrailIcon ?? "").toLowerCase();
      // Snowshoe loops share the list; they aren't ski runs.
      if (icon === "snowshoe" || t.Nordic === "Yes") continue;
      trails.push({
        name,
        area: areaName,
        difficulty: ICON[icon] ?? "other",
        open: liftStatus(t.StatusEnglish ?? t.Status) === "open",
        groomed: t.Grooming === "Yes",
      });
    }
  }

  const s = isObj(r.SnowReport) ? r.SnowReport : {};
  const counts = [s.TotalOpenLifts, s.TotalLifts, s.TotalOpenTrails, s.TotalTrails].map(num);
  const reported = counts.every((n) => n !== null)
    ? { liftsOpen: counts[0]!, lifts: counts[1]!, trailsOpen: counts[2]!, trails: counts[3]! }
    : null;

  return { asOf: isoTime(r.LastUpdate), lifts, trails, reported };
}
