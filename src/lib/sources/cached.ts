import { cacheLife } from "next/cache";
import { airNowHour, hourIso } from "../air-quality";
import { buildNdfdFrames, forecastProduct, pickNdfdTimes } from "../forecast";
import { ecmwfForecast } from "./ecmwf-frames";
import { BLEND_MODELS, type DeterministicRun, type ModelRun, type PreviousRuns } from "../openmeteo";
import {
  buildDays,
  currentWeather,
  hourlyUrl,
  type CurrentWeather,
  type GridAmounts,
  type PeriodForecast,
  type PointInfo,
} from "../point-forecast";
import { buildBlend, type BandRequest } from "../snow-blend";
import { buildPast } from "../snow-past";
import { verify } from "../snow-verify";
import { learnType } from "../type-verify";
import {
  buildReport,
  dailyChanges,
  dailyWater,
  nearestStation,
  verificationStations,
  type SnotelDepth,
  type SnotelReport,
  type SnotelStation,
  type StationSeries,
} from "../snotel";
import { buildDrive, disabledPlan, type DrivePlan } from "../drive";
import { buildRoadMap, buildRoads, type RoadFeeds, type RoadMapData, type RoadsData } from "../roads";
import type { PlowsData, RoadWeatherData } from "../road-weather";
import { convectiveDate } from "../reports";
import type { ConditionsSite, ResortConditions } from "../resort-conditions";
import { utcDate } from "../smoke";
import type { SnowpackData } from "../snowpack";
import type { ResortWebcams, WebcamFeed } from "../webcams";
import type {
  LatLng,
  AirQualityData,
  AirQualitySite,
  ForecastFrames,
  ForecastProductId,
  GeocodeResult,
  Hotspot,
  OutlookData,
  OutlookProduct,
  PointForecast,
  ReportsData,
  BlendVerification,
  SnowBlend,
  SnowPast,
  Ring,
  SmokeData,
  StormAlert,
  StormReport,
  TropicalData,
  WildfireData,
  WildfireIncident,
  WildfirePerimeter,
} from "../types";
import {
  AIRNOW_LOOKBACK_HOURS,
  fetchAirNowHour,
  fetchAlertFeed,
  fetchGaugeData,
  fetchGaugeDepths,
  fetchGaugeHindcasts,
  fetchPreviousRuns,
  gaugePoint,
  TYPE_MODEL,
  VERIFY_MODELS,
  type GaugePoint,
  fetchFireIncidents,
  fetchFirePerimeters,
  fetchGeocode,
  fetchGridAmounts,
  fetchHotspots,
  fetchHrrrFrames,
  fetchModelRun,
  fetchNdfdTimes,
  fetchOutlook,
  fetchPeriods,
  fetchPoint,
  fetchReportDay,
  fetchResortConditions,
  fetchWebcams,
  fetchSmokeDay,
  fetchSnotelDepths,
  fetchSnowpack,
  cotripKey,
  fetchRoadFeeds,
  fetchRoadWeather,
  fetchPlows,
  fetchSnotelStation,
  fetchSnotelStations,
  PAST_MODELS,
  fetchTropical,
  fetchWwaOutlines,
  fetchZoneOutline,
  joinOutlines,
  UpstreamError,
  type AlertFeed,
} from "./upstream";

/**
 * The upstream feeds behind Next's `use cache`, one entry per distinct
 * argument list and a named profile each (see `next.config.ts`).
 *
 * Every browser polls on its own timer; these entries are what keep that
 * from turning into one upstream request per browser per poll.
 *
 * Failures are returned, not thrown, and cached under the short `failure`
 * profile. That makes an outage behave predictably — retried every half
 * minute, never baked in for a feed's full lifetime — without depending on
 * how the framework treats a scope that throws. Browsers keep showing the
 * last good data they have while a feed is failing.
 */

export type Fetched<T> = { ok: true; value: T } | { ok: false; error: string };

function failure(error: unknown): { ok: false; error: string } {
  cacheLife("failure");
  return { ok: false, error: error instanceof UpstreamError ? error.message : String(error) };
}

async function getAlertFeed(): Promise<Fetched<AlertFeed>> {
  "use cache";
  try {
    const value = await fetchAlertFeed();
    cacheLife("alerts");
    return { ok: true, value };
  } catch (error) {
    return failure(error);
  }
}

async function getWwaOutlines(): Promise<Fetched<Record<string, Ring[]>>> {
  "use cache";
  try {
    const value = await fetchWwaOutlines();
    cacheLife("outlines");
    return { ok: true, value };
  } catch (error) {
    return failure(error);
  }
}

/** One zone's outline. Zones are redrawn once in a long while, so this is kept for days. */
async function getZoneOutline(zoneUrl: string): Promise<Fetched<Ring[]>> {
  "use cache";
  try {
    const value = await fetchZoneOutline(zoneUrl);
    cacheLife("zones");
    return { ok: true, value };
  } catch (error) {
    return failure(error);
  }
}

/**
 * Every active NWS alert, with outlines joined on. Not itself cached: it
 * stitches together three cached sources with different lifetimes — the
 * alert list (a minute), the map service's outlines (a few minutes) and
 * individual zones (days). Only the alert list failing is an error.
 */
export async function getAlerts(): Promise<Fetched<StormAlert[]>> {
  const [feed, outlines] = await Promise.all([getAlertFeed(), getWwaOutlines()]);
  if (!feed.ok) return feed;
  if (!outlines.ok) console.error(`[outside] alert outlines failed: ${outlines.error}`);
  const value = await joinOutlines(feed.value, outlines.ok ? outlines.value : null, async (url) => {
    const zone = await getZoneOutline(url);
    return zone.ok ? zone.value : null;
  });
  return { ok: true, value };
}

export async function getTropical(): Promise<Fetched<TropicalData>> {
  "use cache";
  try {
    const value = await fetchTropical();
    cacheLife("tropical");
    return { ok: true, value };
  } catch (error) {
    return failure(error);
  }
}

async function getFireIncidents(): Promise<Fetched<WildfireIncident[]>> {
  "use cache";
  try {
    const value = await fetchFireIncidents();
    cacheLife("fires");
    return { ok: true, value };
  } catch (error) {
    return failure(error);
  }
}

async function getFirePerimeters(): Promise<Fetched<WildfirePerimeter[]>> {
  "use cache";
  try {
    const value = await fetchFirePerimeters();
    cacheLife("perimeters");
    return { ok: true, value };
  } catch (error) {
    return failure(error);
  }
}

/**
 * Wildfires with their perimeters. Not itself cached: incidents change
 * through the day, perimeters mostly once a day after the night's mapping
 * flights, so each has its own entry. Only incidents failing is an error.
 */
export async function getFires(): Promise<Fetched<WildfireData>> {
  const [incidents, perimeters] = await Promise.all([getFireIncidents(), getFirePerimeters()]);
  if (!incidents.ok) return incidents;
  if (!perimeters.ok) console.error(`[outside] fire perimeters failed: ${perimeters.error}`);
  return {
    ok: true,
    value: {
      incidents: incidents.value,
      perimeters: perimeters.ok ? perimeters.value : [],
      perimetersMissing: !perimeters.ok,
    },
  };
}

export async function getHotspots(): Promise<Fetched<Hotspot[]>> {
  "use cache";
  try {
    const value = await fetchHotspots();
    cacheLife("hotspots");
    return { ok: true, value };
  } catch (error) {
    return failure(error);
  }
}

/** One UTC day's smoke; `date` is the key, so each day is its own entry. */
async function getSmokeDay(date: string): Promise<Fetched<SmokeData | null>> {
  "use cache";
  try {
    const value = await fetchSmokeDay(date);
    cacheLife("smoke");
    return { ok: true, value };
  } catch (error) {
    return failure(error);
  }
}

/**
 * Today's smoke, or yesterday's until today's has plumes. Not itself
 * cached: which day is "today" must be read outside a cache scope.
 */
export async function getSmoke(now: Date): Promise<Fetched<SmokeData>> {
  const todayDate = utcDate(now);
  const today = await getSmokeDay(todayDate);
  if (!today.ok) return today;
  if (today.value && today.value.plumes.length > 0) return { ok: true, value: today.value };
  const yesterday = await getSmokeDay(utcDate(now, 1));
  if (yesterday.ok && yesterday.value) return { ok: true, value: yesterday.value };
  return { ok: true, value: today.value ?? { date: todayDate, plumes: [] } };
}

/**
 * One hour's AirNow file; `hour` is the key. An hour that isn't published
 * yet is remembered only briefly, so it's picked up soon after it lands.
 */
async function getAirNowHour(hour: string): Promise<Fetched<AirQualitySite[] | null>> {
  "use cache";
  try {
    const value = await fetchAirNowHour(hour);
    if (value) cacheLife("airQuality");
    else cacheLife("failure");
    return { ok: true, value };
  } catch (error) {
    return failure(error);
  }
}

/**
 * The newest published hour of air quality. Not itself cached: which hours
 * are recent must be read outside a cache scope.
 */
export async function getAirQuality(now: Date): Promise<Fetched<AirQualityData>> {
  for (let ago = 1; ago <= AIRNOW_LOOKBACK_HOURS; ago++) {
    const hour = airNowHour(now, ago);
    const result = await getAirNowHour(hour);
    if (!result.ok) return result;
    if (result.value) return { ok: true, value: { hour: hourIso(hour), sites: result.value } };
  }
  return { ok: false, error: `AirNow has no observations for the last ${AIRNOW_LOOKBACK_HOURS} hours` };
}

async function getHrrrFrames(): Promise<Fetched<ForecastFrames>> {
  "use cache";
  try {
    const value = await fetchHrrrFrames();
    cacheLife("forecast");
    return { ok: true, value };
  } catch (error) {
    return failure(error);
  }
}

async function getNdfdTimes(layer: string): Promise<Fetched<string[]>> {
  "use cache";
  try {
    const value = await fetchNdfdTimes(layer);
    cacheLife("forecast");
    return { ok: true, value };
  } catch (error) {
    return failure(error);
  }
}

/**
 * A forecast product's frames. NDFD's are picked from its valid times here,
 * outside the cache, because which ones are still ahead depends on `now`.
 * `timeZone` places the ECMWF daily totals' mornings.
 */
export async function getForecast(id: ForecastProductId, now: number, timeZone: string): Promise<Fetched<ForecastFrames>> {
  const product = forecastProduct(id);
  if (product.ecmwf) return ecmwfForecast(id, product.ecmwf, now, timeZone);
  if (!product.ndfd) return getHrrrFrames();
  const times = await getNdfdTimes(product.ndfd.layer);
  if (!times.ok) return times;
  return { ok: true, value: buildNdfdFrames(product, pickNdfdTimes(times.value, now)) };
}

/**
 * `date` is part of the cache key, so today's entry naturally rolls over
 * when SPC's day does, and yesterday's is a different entry from today's.
 */
async function getReportDay(date: string, isToday: boolean): Promise<Fetched<StormReport[]>> {
  "use cache";
  try {
    const value = await fetchReportDay(date, isToday);
    if (isToday) cacheLife("reportsToday");
    else cacheLife("reportsPast");
    return { ok: true, value };
  } catch (error) {
    return failure(error);
  }
}

/**
 * The last `days` convective days, newest first. Not itself cached: the
 * dates depend on the current time, which must be read outside a cache scope.
 * A day that fails is reported as such rather than failing the whole request.
 */
export async function getRecentReports(days: number, now: Date): Promise<Fetched<ReportsData>> {
  const dates = Array.from({ length: days }, (_, offset) => convectiveDate(now, offset));
  const results = await Promise.all(dates.map((date, i) => getReportDay(date, i === 0)));

  const firstError = results.find((r) => !r.ok);
  if (results.every((r) => !r.ok) && firstError && !firstError.ok) {
    return { ok: false, error: firstError.error };
  }

  const reports: StormReport[] = [];
  const seen = new Set<string>();
  const summary = results.map((result, i) => {
    if (!result.ok) return { date: dates[i], ok: false, count: 0 };
    for (const report of result.value) {
      if (seen.has(report.id)) continue;
      seen.add(report.id);
      reports.push(report);
    }
    return { date: dates[i], ok: true, count: result.value.length };
  });
  return { ok: true, value: { reports, days: summary } };
}

export async function getOutlook(product: OutlookProduct): Promise<Fetched<OutlookData>> {
  "use cache";
  try {
    const value = await fetchOutlook(product);
    cacheLife("outlook");
    return { ok: true, value };
  } catch (error) {
    return failure(error);
  }
}

/**
 * `query` must already be normalized, so equal searches share an entry.
 * Only successes are worth keeping for long; a failed search is retried
 * after the short failure window.
 */
export async function getGeocode(query: string): Promise<Fetched<GeocodeResult[]>> {
  "use cache";
  try {
    const value = await fetchGeocode(query);
    cacheLife("geocode");
    return { ok: true, value };
  } catch (error) {
    return failure(error);
  }
}

/** Which grid cell covers a spot. `lat`/`lon` must already be rounded, so repeats share an entry. */
async function getPoint(lat: number, lon: number): Promise<Fetched<PointInfo>> {
  "use cache";
  try {
    const value = await fetchPoint(lat, lon);
    cacheLife("points");
    return { ok: true, value };
  } catch (error) {
    return failure(error);
  }
}

async function getPeriods(forecastUrl: string): Promise<Fetched<PeriodForecast>> {
  "use cache";
  try {
    const value = await fetchPeriods(forecastUrl);
    cacheLife("pointForecast");
    return { ok: true, value };
  } catch (error) {
    return failure(error);
  }
}

async function getGridAmounts(gridUrl: string): Promise<Fetched<GridAmounts>> {
  "use cache";
  try {
    const value = await fetchGridAmounts(gridUrl);
    cacheLife("pointForecast");
    return { ok: true, value };
  } catch (error) {
    return failure(error);
  }
}

/**
 * A spot's 7-day forecast. Not itself cached: rows are cut at `now`, and
 * the grid cell, the wording and the amounts each have their own entry.
 * Only the wording failing is an error; without the grid the rows still
 * show, just without snow and precipitation amounts.
 */
export async function getPointForecast(lat: number, lon: number, now: number): Promise<Fetched<PointForecast>> {
  const point = await getPoint(lat, lon);
  if (!point.ok) return point;
  const [periods, grid] = await Promise.all([getPeriods(point.value.forecastUrl), getGridAmounts(point.value.gridUrl)]);
  if (!periods.ok) return periods;
  if (!grid.ok) console.error(`[outside] forecast grid failed: ${grid.error}`);
  return {
    ok: true,
    value: {
      place: point.value.place,
      updated: periods.value.updated,
      days: buildDays(periods.value, grid.ok ? grid.value : null, now),
      amountsMissing: !grid.ok,
    },
  };
}

/** A cell's hourly forecast. Same lifetime as the day-and-night wording: a new hour every hour. */
async function getHourly(forecastUrl: string): Promise<Fetched<PeriodForecast>> {
  "use cache";
  try {
    const value = await fetchPeriods(hourlyUrl(forecastUrl));
    cacheLife("pointForecast");
    return { ok: true, value };
  } catch (error) {
    return failure(error);
  }
}

/**
 * A spot's conditions this hour, for a saved place's row. Not itself cached:
 * the hour is picked at `now` from the cached hourly forecast. `null` when
 * NWS has no hour from now on.
 */
export async function getCurrentWeather(lat: number, lon: number, now: number): Promise<Fetched<CurrentWeather | null>> {
  const point = await getPoint(lat, lon);
  if (!point.ok) return point;
  const hourly = await getHourly(point.value.forecastUrl);
  if (!hourly.ok) return hourly;
  return { ok: true, value: currentWeather(hourly.value, now) };
}

/** Keep each model's run about as long as the model takes to run again. */
function cacheModelRun(key: string): void {
  const model = BLEND_MODELS.find((m) => m.key === key);
  if (model?.kind === "ensemble") cacheLife("modelsEnsemble");
  else if (key === "hrrr" || key === "hrdps" || key === "nbm") cacheLife("modelsHourly");
  else cacheLife("modelsGlobal");
}

const M_PER_FT = 0.3048;

/** One model's run for a spot, at `elevationFt` when known. `lat`/`lon` must already be rounded. */
async function getModelRun(key: string, lat: number, lon: number, elevationFt: number | null): Promise<Fetched<ModelRun>> {
  "use cache";
  try {
    const model = BLEND_MODELS.find((m) => m.key === key);
    if (!model) throw new Error(`unknown model ${key}`);
    const value = await fetchModelRun(model, lat, lon, false, elevationFt === null ? null : elevationFt * M_PER_FT);
    cacheModelRun(key);
    return { ok: true, value };
  } catch (error) {
    return failure(error);
  }
}

/** One model's previous runs at a set of gauges. A new run lands a few times a day; the window moves daily. */
async function getPreviousRuns(key: string, points: GaugePoint[]): Promise<Fetched<PreviousRuns[]>> {
  "use cache";
  try {
    const model = VERIFY_MODELS.find((m) => m.key === key);
    if (!model) throw new Error(`unknown model ${key}`);
    const value = await fetchPreviousRuns(model, points);
    cacheLife("verification");
    return { ok: true, value };
  } catch (error) {
    return failure(error);
  }
}

/** The snow-type model's last month of hours at a set of gauges; the window moves daily. */
async function getGaugeHindcasts(points: GaugePoint[]): Promise<Fetched<DeterministicRun[]>> {
  "use cache";
  try {
    const value = await fetchGaugeHindcasts(points);
    cacheLife("verification");
    return { ok: true, value };
  } catch (error) {
    return failure(error);
  }
}

/** A set of gauges' hourly depth over the verification window. */
async function getGaugeDepths(ids: string[]): Promise<Fetched<Map<string, StationSeries>>> {
  "use cache";
  try {
    const value = await fetchGaugeDepths(ids, Date.now());
    cacheLife("verification");
    return { ok: true, value };
  } catch (error) {
    return failure(error);
  }
}

/** A set of gauges' daily readings over the verification window. */
async function getGaugeData(ids: string[]): Promise<Fetched<Map<string, StationSeries>>> {
  "use cache";
  try {
    const value = await fetchGaugeData(ids, Date.now());
    cacheLife("verification");
    return { ok: true, value };
  } catch (error) {
    return failure(error);
  }
}

/**
 * How the models have done against the gauges near a spot, for its height.
 * Not itself cached — it's cheap arithmetic over entries that are, and the
 * gauges and runs are shared by every nearby place that picks the same ones.
 * Null when there's no gauge near or SNOTEL is down; the blend then keeps
 * its starting weights.
 */
async function getVerification(lat: number, lon: number, targetFt: number, now: number): Promise<BlendVerification | null> {
  const stations = await getSnotelStations();
  if (!stations.ok) return null;
  const near = verificationStations(stations.value, lat, lon, targetFt);
  if (near.length === 0) return null;
  const points = near.map((n) => gaugePoint(n.station));
  const [data, depths, hindcasts, runs] = await Promise.all([
    getGaugeData(near.map((n) => n.station.id)),
    getGaugeDepths(near.map((n) => n.station.id)),
    getGaugeHindcasts(points),
    Promise.all(VERIFY_MODELS.map((m) => getPreviousRuns(m.key, points))),
  ]);
  if (!data.ok) {
    console.error(`[outside] verification gauges failed: ${data.error}`);
    return null;
  }
  for (const [i, r] of runs.entries()) if (!r.ok) console.error(`[outside] previous ${VERIFY_MODELS[i].key} runs failed: ${r.error}`);
  if (!depths.ok) console.error(`[outside] hourly gauge depth failed: ${depths.error}`);
  if (!hindcasts.ok) console.error(`[outside] ${TYPE_MODEL.key} gauge hindcast failed: ${hindcasts.error}`);
  const type = learnType(
    near.map((n, s) => ({
      station: n.station,
      changes: dailyChanges(
        data.value.get(n.station.id),
        depths.ok ? depths.value.get(n.station.id)?.get("SNWD") : undefined,
        n.station.utcOffset,
      ),
      hindcast: hindcasts.ok ? (hindcasts.value[s] ?? null) : null,
    })),
    now,
    TYPE_MODEL.key,
  );
  const verification = verify(
    near.map((n) => ({ ...n, water: dailyWater(data.value.get(n.station.id)) })),
    VERIFY_MODELS.map((m, i) => {
      const r = runs[i];
      return { key: m.key, runs: near.map((_, s) => (r.ok ? (r.value[s] ?? null) : null)) };
    }),
    targetFt,
    now,
  );
  return verification && { ...verification, type };
}

/**
 * A spot's snow blend, at `elevationFt` when known (a resort's
 * mid-mountain), and at each of `bands`. Not itself cached: the half-days
 * are cut at `now`, and each model has its own entry. Models that fail are
 * left out and named; only every model failing is an error.
 */
export async function getSnowBlend(
  lat: number,
  lon: number,
  elevationFt: number | null,
  bands: BandRequest[],
  now: number,
): Promise<Fetched<SnowBlend>> {
  const results = await Promise.all(BLEND_MODELS.map((m) => getModelRun(m.key, lat, lon, elevationFt)));
  const runs = results.flatMap((r) => (r.ok ? [r.value] : []));
  const failed = BLEND_MODELS.filter((_, i) => !results[i].ok).map((m) => m.key);
  if (runs.length === 0) return results[0] as Fetched<SnowBlend>;
  for (const key of failed) {
    const r = results[BLEND_MODELS.findIndex((m) => m.key === key)];
    if (!r.ok) console.error(`[outside] ${key} run failed: ${r.error}`);
  }
  // The height the runs are for: the one asked, or Open-Meteo's terrain at the spot.
  const terrainM = runs.find((r) => r.elevation !== null)?.elevation ?? null;
  const here = elevationFt ?? (terrainM === null ? null : terrainM / M_PER_FT);
  const verification = here === null ? null : await getVerification(lat, lon, here, now);
  return { ok: true, value: buildBlend(runs, now, failed, { verification, bands }) };
}

/** One model's last 16 days at a spot, at `elevationFt` when known. `lat`/`lon` must already be rounded. */
async function getPastRun(key: string, lat: number, lon: number, elevationFt: number | null): Promise<Fetched<ModelRun>> {
  "use cache";
  try {
    const model = PAST_MODELS.find((m) => m.key === key);
    if (!model) throw new Error(`unknown model ${key}`);
    const value = await fetchModelRun(model, lat, lon, true, elevationFt === null ? null : elevationFt * M_PER_FT);
    cacheLife("modelsPast");
    return { ok: true, value };
  } catch (error) {
    return failure(error);
  }
}

async function getSnotelStations(): Promise<Fetched<SnotelStation[]>> {
  "use cache";
  try {
    const value = await fetchSnotelStations();
    cacheLife("snotelStations");
    return { ok: true, value };
  } catch (error) {
    return failure(error);
  }
}

/** Every SNOTEL station's latest depth: one entry for everyone's resort lists. */
/**
 * COtrip's four feeds, parsed, in one shared entry — the resort drives and
 * the map layer are both built from it, so turning the layer on never means a
 * second trip upstream. Null when the server has no COtrip key.
 */
async function getRoadFeeds(): Promise<Fetched<RoadFeeds> | null> {
  "use cache";
  const key = cotripKey();
  if (!key) {
    cacheLife("roads");
    return null;
  }
  try {
    const value = await fetchRoadFeeds(key, Date.now());
    cacheLife("roads");
    return { ok: true, value };
  } catch (error) {
    return failure(error);
  }
}

/** Every Colorado resort's drive. Not itself cached: matching is cheap. */
export async function getRoads(): Promise<Fetched<RoadsData>> {
  const feeds = await getRoadFeeds();
  if (!feeds) return { ok: true, value: { enabled: false, missing: [], resorts: {} } };
  return feeds.ok ? { ok: true, value: buildRoads(feeds.value) } : feeds;
}

/**
 * The drive to one Colorado resort from near `you`, stretch by stretch.
 * Built from the shared COtrip entry on each call: routing a few dozen towns
 * costs nothing next to a trip upstream.
 */
export async function getDrive(resortId: string, you: LatLng | null): Promise<Fetched<DrivePlan>> {
  const feeds = await getRoadFeeds();
  if (!feeds) return { ok: true, value: disabledPlan() };
  return feeds.ok ? { ok: true, value: buildDrive(resortId, you, feeds.value, Date.now()) } : feeds;
}

/** Colorado's highways and what's on them, for the map. */
export async function getRoadMap(): Promise<Fetched<RoadMapData>> {
  const feeds = await getRoadFeeds();
  if (!feeds) return { ok: true, value: { enabled: false, missing: [], segments: [], issues: [] } };
  return feeds.ok ? { ok: true, value: buildRoadMap(feeds.value) } : feeds;
}

/** CDOT's road weather stations, for the map. */
export async function getRoadWeather(): Promise<Fetched<RoadWeatherData>> {
  "use cache";
  const key = cotripKey();
  if (!key) {
    cacheLife("roadWeather");
    return { ok: true, value: { enabled: false, stations: [] } };
  }
  try {
    const stations = await fetchRoadWeather(key, Date.now());
    cacheLife("roadWeather");
    return { ok: true, value: { enabled: true, stations } };
  } catch (error) {
    return failure(error);
  }
}

/** Snowplows out working, for the map. */
export async function getPlows(): Promise<Fetched<PlowsData>> {
  "use cache";
  const key = cotripKey();
  if (!key) {
    cacheLife("plows");
    return { ok: true, value: { enabled: false, plows: [] } };
  }
  try {
    const plows = await fetchPlows(key, Date.now());
    cacheLife("plows");
    return { ok: true, value: { enabled: true, plows } };
  } catch (error) {
    return failure(error);
  }
}

export async function getSnowDepths(): Promise<Fetched<SnotelDepth[]>> {
  "use cache";
  const stations = await getSnotelStations();
  if (!stations.ok) return stations;
  try {
    const value = await fetchSnotelDepths(stations.value, Date.now());
    cacheLife("snotel");
    return { ok: true, value };
  } catch (error) {
    return failure(error);
  }
}

async function getSnotelStation(id: string): Promise<Fetched<{ daily?: StationSeries; hourly?: StationSeries }>> {
  "use cache";
  try {
    const value = await fetchSnotelStation(id, Date.now());
    cacheLife("snotel");
    return { ok: true, value };
  } catch (error) {
    return failure(error);
  }
}

/**
 * A spot's last 15 days of snow: the models' hindcast, and the nearest
 * SNOTEL station's measurements. Not itself cached: hours are cut at `now`,
 * and each model and station has its own entry. SNOTEL is a bonus — the
 * models alone still answer when it's down or there's no station near.
 * `elevationFt`, when known (a resort's mid-mountain), is the height the
 * models' temperatures are corrected to and steers which station.
 */
export async function getSnowPast(
  lat: number,
  lon: number,
  elevationFt: number | null,
  now: number,
): Promise<Fetched<SnowPast>> {
  const [results, stations] = await Promise.all([
    Promise.all(PAST_MODELS.map((m) => getPastRun(m.key, lat, lon, elevationFt))),
    getSnotelStations(),
  ]);
  const runs = results.flatMap((r) => (r.ok ? [r.value] : []));
  const failed = PAST_MODELS.filter((_, i) => !results[i].ok).map((m) => m.key);
  if (runs.length === 0) return results[0] as Fetched<SnowPast>;
  for (const [i, r] of results.entries()) if (!r.ok) console.error(`[outside] past ${PAST_MODELS[i].key} failed: ${r.error}`);

  let snotel: SnowPast["snotel"] = null;
  if (!stations.ok) console.error(`[outside] SNOTEL stations failed: ${stations.error}`);
  const near = stations.ok ? nearestStation(stations.value, lat, lon, elevationFt) : null;
  if (near) {
    const data = await getSnotelStation(near.station.id);
    if (data.ok) snotel = buildReport(near.station, near.miles, data.value.daily, data.value.hourly);
    else console.error(`[outside] SNOTEL ${near.station.id} failed: ${data.error}`);
  }
  return { ok: true, value: { ...buildPast(runs, now, failed), snotel } };
}

/**
 * What's on the ground near a spot: the nearest SNOTEL station's depth and
 * the new snow it measured, without the models' hindcast — two cached SNOTEL
 * reads, shared by everyone looking at the same station.
 */
export async function getSnowGround(lat: number, lon: number, elevationFt: number | null): Promise<Fetched<{ snotel: SnotelReport | null }>> {
  const stations = await getSnotelStations();
  if (!stations.ok) return stations;
  const near = nearestStation(stations.value, lat, lon, elevationFt);
  if (!near) return { ok: true, value: { snotel: null } };
  const data = await getSnotelStation(near.station.id);
  if (!data.ok) return data;
  return { ok: true, value: { snotel: buildReport(near.station, near.miles, data.value.daily, data.value.hourly) } };
}

/** A resort's own snow report and lift and trail status: one entry per resort, shared by everyone. */
export async function getResortConditions(site: ConditionsSite): Promise<Fetched<ResortConditions>> {
  "use cache";
  try {
    const value = await fetchResortConditions(site);
    cacheLife("resortConditions");
    return { ok: true, value };
  } catch (error) {
    return failure(error);
  }
}

/** A resort's webcams' newest images: one entry per resort, shared by everyone. */
export async function getWebcams(feed: WebcamFeed): Promise<Fetched<ResortWebcams>> {
  "use cache";
  try {
    const value = await fetchWebcams(feed);
    cacheLife("webcams");
    return { ok: true, value };
  } catch (error) {
    return failure(error);
  }
}

/** Every SNOTEL station's snowpack against its median, for the map: one shared entry. */
export async function getSnowpack(): Promise<Fetched<SnowpackData>> {
  "use cache";
  const stations = await getSnotelStations();
  if (!stations.ok) return stations;
  try {
    const value = await fetchSnowpack(stations.value, Date.now());
    // Missing a state, try again soon rather than hiding it for hours.
    if (value.missing.length > 0) cacheLife("snowpackPartial");
    else cacheLife("snowpack");
    return { ok: true, value };
  } catch (error) {
    return failure(error);
  }
}
