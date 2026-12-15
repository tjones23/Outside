import { execSync } from "node:child_process";
import type { NextConfig } from "next";

/**
 * Cache windows for Outside's upstream feeds.
 *
 * Each is a named Next 16 cache profile so `cacheLife("alerts")` reads clearly
 * at the call site in `src/lib/sources/`. `revalidate` is the number that
 * matters: how often a busy server goes back upstream. Every browser polls
 * the API routes on its own timer, and all of them share these entries.
 */
const MINUTE = 60;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/**
 * Which build this is, for the browser's stored feed copies (`src/lib/feed-cache.ts`):
 * a copy written by another build is ignored, so a change to a feed's shape
 * never meets an old copy. The commit, so every build of the same code agrees.
 */
function buildTag(): string {
  try {
    return execSync("git rev-parse --short HEAD", { stdio: ["ignore", "pipe", "ignore"] }).toString().trim();
  } catch {
    return "unknown";
  }
}

const nextConfig: NextConfig = {
  cacheComponents: true,

  env: { OUTSIDE_BUILD: buildTag() },

  cacheLife: {
    // Warnings are issued and cancelled minute to minute; NWS itself caches
    // the active-alerts endpoint for about a minute.
    alerts: { stale: 30, revalidate: MINUTE, expire: 3 * MINUTE },
    // NWS's map service redraws zone-based alert outlines every 5 minutes.
    outlines: { stale: MINUTE, revalidate: 2 * MINUTE, expire: 15 * MINUTE },
    // A forecast zone or county outline: redrawn by NWS a few times a year.
    zones: { stale: HOUR, revalidate: 7 * DAY, expire: 30 * DAY },
    // NHC advisories come every 6 hours (3 with watches up), the outlook
    // every 6; positions in between are special advisories.
    tropical: { stale: MINUTE, revalidate: 10 * MINUTE, expire: HOUR },
    // HRRR runs hourly; NDFD's near-term grids update every half hour.
    forecast: { stale: MINUTE, revalidate: 10 * MINUTE, expire: HOUR },
    // Today's SPC reports trickle in all day.
    reportsToday: { stale: MINUTE, revalidate: 5 * MINUTE, expire: 30 * MINUTE },
    // Past days are mostly settled, but SPC does revise them for a while.
    reportsPast: { stale: MINUTE, revalidate: 30 * MINUTE, expire: 6 * HOUR },
    // Outlooks are reissued a handful of times a day.
    outlook: { stale: MINUTE, revalidate: 15 * MINUTE, expire: 2 * HOUR },
    // Wildfire incidents: WFIGS takes edits from dispatch all day.
    fires: { stale: MINUTE, revalidate: 5 * MINUTE, expire: 30 * MINUTE },
    // Perimeters are mostly remapped once a day, after night infrared flights.
    perimeters: { stale: MINUTE, revalidate: 15 * MINUTE, expire: 2 * HOUR },
    // VIIRS passes come a few times a day per satellite; FIRMS posts them
    // within about three hours.
    hotspots: { stale: MINUTE, revalidate: 15 * MINUTE, expire: 2 * HOUR },
    // HMS analysts add smoke plumes through the day as GOES imagery comes in.
    smoke: { stale: MINUTE, revalidate: 30 * MINUTE, expire: 6 * HOUR },
    // AirNow republishes recent hours as late readings arrive.
    airQuality: { stale: MINUTE, revalidate: 15 * MINUTE, expire: 2 * HOUR },
    // COtrip: chain and traction laws go on and off with the weather, and
    // closures and travel times change minute to minute on I-70.
    roads: { stale: MINUTE, revalidate: 5 * MINUTE, expire: 30 * MINUTE },
    // CDOT's road weather stations report every few minutes.
    roadWeather: { stale: MINUTE, revalidate: 5 * MINUTE, expire: 30 * MINUTE },
    // Plows move, but the fleet feed is ~36 pages and a couple of MB a fetch:
    // every 3 minutes keeps them current without leaning on COtrip.
    plows: { stale: MINUTE, revalidate: 3 * MINUTE, expire: 15 * MINUTE },
    // A failed upstream request, remembered briefly so an outage costs one
    // upstream request per feed every half minute, not one per poll.
    failure: { stale: 30, revalidate: 30, expire: MINUTE },
    // Which NWS grid cell covers a spot: changes only when NWS redraws its grids.
    points: { stale: HOUR, revalidate: 7 * DAY, expire: 30 * DAY },
    // A saved place's 7-day forecast. Offices reissue a few times a day and
    // update the grid in between as conditions change.
    pointForecast: { stale: MINUTE, revalidate: 15 * MINUTE, expire: 2 * HOUR },
    // Snow blend model runs, kept about as long as each model takes to run
    // again: HRRR, HRDPS and NBM hourly; global models every 6 hours, landing
    // over a few hours; ensembles every 6.
    modelsHourly: { stale: MINUTE, revalidate: HOUR, expire: 3 * HOUR },
    modelsGlobal: { stale: MINUTE, revalidate: 3 * HOUR, expire: 9 * HOUR },
    modelsEnsemble: { stale: MINUTE, revalidate: 6 * HOUR, expire: 12 * HOUR },
    // The models' recent past for the 15-day hindcast: its newest hours
    // change as each run lands, the rest hardly at all.
    modelsPast: { stale: MINUTE, revalidate: HOUR, expire: 6 * HOUR },
    // The models' previous runs and the gauges' daily readings that verify
    // them: a 30-day window that moves a day at a time, so a few refreshes a
    // day are plenty.
    verification: { stale: MINUTE, revalidate: 6 * HOUR, expire: DAY },
    // SNOTEL stations report hourly and NRCS posts the readings within the hour.
    snotel: { stale: MINUTE, revalidate: 30 * MINUTE, expire: 3 * HOUR },
    // Snowpack against median, from SNOTEL's daily values: NRCS posts each
    // day's midnight reading in the early morning, so a few refreshes a day.
    snowpack: { stale: MINUTE, revalidate: 3 * HOUR, expire: DAY },
    // The same with a state that failed to load: try again in a few minutes.
    snowpackPartial: { stale: MINUTE, revalidate: 10 * MINUTE, expire: HOUR },
    // A resort's own snow report and lift status. Patrol updates the report
    // early each morning; lifts go from scheduled to open around opening
    // time and open, hold and close through the day, and the resorts' feeds
    // follow within minutes.
    //
    // `expire` is kept short on purpose. Past `revalidate`, a request gets
    // the old entry while a fresh one loads behind it; only past `expire`
    // does it wait for fresh data. Mostly one person looks at a resort, now
    // and then, so with a long `expire` each visit was shown what was true at
    // the previous one: lifts still "scheduled" an hour after they opened.
    // Past 5 minutes the request waits instead (a couple of seconds).
    resortConditions: { stale: MINUTE, revalidate: 2 * MINUTE, expire: 5 * MINUTE },
    // Resort webcams: Roundshot captures every ten minutes, and YouTube
    // refreshes a live thumbnail every few. A CamStreamer cam can switch
    // streams, and an HDRelay cam can go dark, at any time.
    webcams: { stale: MINUTE, revalidate: 5 * MINUTE, expire: 30 * MINUTE },
    // The SNOTEL network itself: a station is added or retired a few times a year.
    snotelStations: { stale: HOUR, revalidate: DAY, expire: 7 * DAY },
    // Place names don't move. Long caching is also what Nominatim's usage
    // policy asks of every client.
    geocode: { stale: MINUTE, revalidate: 30 * DAY, expire: 90 * DAY },
  },
};

export default nextConfig;
