/**
 * Aspen Snowmass's own feeds, one per mountain: `SnowReport/Feed` for snow
 * and open counts, `GroomingReport/Feed` for every trail. Aspen doesn't
 * publish lifts one by one, so its lifts are counts only.
 */
import {
  arr,
  hour24,
  isObj,
  monthIndex,
  num,
  str,
  zonedTime,
  type Difficulty,
  type Obj,
  type SnowReport,
  type TerrainStatus,
  type Trail,
} from "./resort-conditions";

const ROOT = "https://www.aspensnowmass.com/AspenSnowmass";
export const aspenSnowUrl = (mountain: string) => `${ROOT}/SnowReport/Feed?mountain=${encodeURIComponent(mountain)}`;
export const aspenGroomingUrl = (mountain: string) => `${ROOT}/GroomingReport/Feed?mountain=${encodeURIComponent(mountain)}`;

/** "09:06 AM Dec 01, 2026", in the resort's zone → epoch ms. */
export function parseAspenTime(v: unknown, timeZone: string): number | null {
  const m = typeof v === "string" ? /(\d{1,2}):(\d{2})\s*([AP]M)\s+([A-Za-z]+)\s+(\d{1,2}),\s*(\d{4})/i.exec(v) : null;
  if (!m || monthIndex(m[4]) < 0) return null;
  const [hour, minute] = hour24(m[1], m[2], m[3]);
  return zonedTime(Number(m[6]), monthIndex(m[4]), Number(m[5]), hour, minute, timeZone);
}

const inches = (v: unknown) => num(isObj(v) ? v.inches : v);

function snowFeed(json: unknown): Obj {
  if (!isObj(json) || !("snowBase" in json)) throw new Error("no snow report in the feed");
  return json;
}

export function parseAspenSnow(json: unknown, timeZone: string): SnowReport {
  const f = snowFeed(json);
  return {
    // `status` is whether the mountain is running, not the snow; Aspen gives no surface summary here.
    conditions: null,
    overnightIn: null,
    day1In: inches(f.snow24Hours),
    day2In: inches(f.snow48Hours),
    day7In: inches(f.snow7Days),
    baseIn: inches(f.snowBase),
    baseHighIn: null,
    seasonIn: null,
    updatedAt: parseAspenTime(f.lastUpdated, timeZone),
  };
}

const DIFFICULTY: Record<string, Difficulty> = {
  beginner: "green",
  intermediate: "blue",
  advanced: "black",
  expert: "double-black",
  extreme: "double-black",
  "terrain-park": "park",
};

/** The grooming feed's trails, with the snow feed's lift and trail counts. */
export function parseAspenTerrain(snowJson: unknown, groomingJson: unknown, timeZone: string): TerrainStatus {
  const snow = snowFeed(snowJson);
  const areas = isObj(groomingJson) ? arr(groomingJson.areas).filter(isObj) : [];
  if (areas.length === 0) throw new Error("no areas in the grooming report");

  const trails: Trail[] = [];
  for (const area of areas) {
    const areaName = str(area.name) ?? "";
    // Skinning routes, not runs.
    if (/uphill/i.test(areaName)) continue;
    for (const t of arr(area.trails)) {
      const name = isObj(t) ? str(t.name) : null;
      if (!isObj(t) || !name) continue;
      trails.push({
        name,
        area: areaName,
        difficulty: DIFFICULTY[String(t.difficulty)] ?? "other",
        open: t.isOpen === true || t.isDayOpen === true,
        groomed: t.isGroomed === true,
      });
    }
  }

  const lifts = isObj(snow.lifts) ? snow.lifts : {};
  const runs = isObj(snow.trails) ? snow.trails : {};
  const counts = [lifts.openCount, lifts.totalCount, runs.openCount, runs.totalCount].map(num);
  const reported = counts.every((n) => n !== null)
    ? { liftsOpen: counts[0]!, lifts: counts[1]!, trailsOpen: counts[2]!, trails: counts[3]! }
    : null;

  return { asOf: parseAspenTime(snow.lastUpdated, timeZone), lifts: [], trails, reported };
}
