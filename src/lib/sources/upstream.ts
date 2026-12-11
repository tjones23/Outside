import { airNowHour, airNowUrl, hourIso, parseAirNow } from "../air-quality";
import {
  NWS_ALERTS_URL,
  NWS_WWA_OUTLINES_URL,
  parseAffectedZones,
  parseNwsAlerts,
  parseWwaOutlines,
  parseZoneOutline,
  withOutlines,
  zonesStillNeeded,
} from "../alerts";
import {
  buildHrrrFrames,
  buildNdfdFrames,
  forecastProduct,
  HRRR_MINUTES,
  hrrrMetaUrl,
  NDFD_CAPABILITIES_URL,
  ndfdGetMapUrl,
  parseHrrrMeta,
  parseNdfdTimes,
  pickNdfdTimes,
} from "../forecast";
import { nominatimUrl, parseNominatim } from "../geocode";
import { mrmsFileUrl, type MrmsProduct } from "../mrms";
import { windFileUrl, windRunCheckUrl } from "../wind";
import { ecmwfFileStem, type ByteRange } from "../ecmwf";
import {
  BLEND_MODELS,
  gaugeHindcastUrl,
  modelUrl,
  parseGaugeHindcasts,
  parseModelRun,
  parsePreviousRuns,
  PAST_MODEL_KEYS,
  pastModelUrl,
  previousRunsUrl,
  TYPE_MODEL_KEY,
  VERIFY_DAYS,
  VERIFY_MODEL_KEYS,
  type BlendModel,
  type DeterministicRun,
  type ModelRun,
  type PreviousRuns,
} from "../openmeteo";
import { buildOutlook } from "../outlook";
import {
  buildDays,
  isNwsUrl,
  parseGridAmounts,
  parsePeriods,
  parsePoint,
  pointsUrl,
  type GridAmounts,
  type PeriodForecast,
  type PointInfo,
} from "../point-forecast";
import { createRateLimiterState, recordHit } from "../rate-limit";
import {
  buildRoads,
  COTRIP_BASE,
  cotripUrl,
  nextOffset,
  parseDestinations,
  parseRoadIncidents,
  parsePlannedEvents,
  parseRoadConditions,
  type CotripFeed,
  type RoadFeeds,
  type RoadsData,
} from "../roads";
import { parsePlows, parseWeatherStations, type RoadWeatherStation, type Snowplow } from "../road-weather";
import { parseSpcCsv, reportsUrl } from "../reports";
import { aspenGroomingUrl, aspenSnowUrl, parseAspenSnow, parseAspenTerrain } from "../conditions-aspen";
import {
  mtnfeedConfigUrl,
  mtnpowderFeedUrl,
  parseMtnfeedConfig,
  parseMtnpowderSnow,
  parseMtnpowderTerrain,
} from "../conditions-mtnpowder";
import {
  LOVELAND_SNOW_URL,
  LOVELAND_TERRAIN_URL,
  parseLovelandSnow,
  parseLovelandTerrain,
} from "../conditions-loveland";
import { parsePowderhornSnow, parsePowderhornTerrain, POWDERHORN_URL } from "../conditions-powderhorn";
import { parsePowdrSnow, parsePowdrTerrain, powdrLiftsUrl, powdrSnowUrl, powdrTrailsUrl } from "../conditions-powdr";
import { parseTellurideSnow, parseTellurideTerrain, TELLURIDE_URL } from "../conditions-telluride";
import { parseSnowReport, parseTerrainStatus } from "../conditions-vail";
import { parseWolfCreekSnow, parseWolfCreekTerrain, WOLF_CREEK_URL } from "../conditions-wolfcreek";
import type { ConditionsSite, ResortConditions, SnowReport, TerrainStatus } from "../resort-conditions";
import { buildBlend, type BandRequest } from "../snow-blend";
import { buildPast } from "../snow-past";
import { verify } from "../snow-verify";
import { learnType } from "../type-verify";
import {
  buildDepths,
  buildReport,
  dailyChanges,
  dailyWater,
  latestDepthsUrl,
  nearestStation,
  parseData,
  parseStations,
  stationDataUrl,
  stationsUrl,
  verificationDataUrl,
  verificationDepthUrl,
  verificationStations,
  type SnotelDepth,
  type SnotelStation,
  type StationSeries,
} from "../snotel";
import { parseSmokeKml, smokeUrl, sortPlumes, utcDate } from "../smoke";
import { buildSnowpack, parseSnowpack, snowpackBatches, snowpackUrl, type SnowpackData } from "../snowpack";
import {
  layerQueryUrl,
  NHC_CURRENT_STORMS_URL,
  NHC_SERVICE_URL,
  OUTLOOK_LAYERS,
  parseCone,
  parseCoastal,
  parseCurrentStorms,
  parseDisturbances,
  parseForecastPoints,
  parseLayerIndex,
  parseOutlookAreas,
  parsePastTrack,
  parseTrack,
  stormLayerId,
  type StormLayer,
} from "../tropical";
import type {
  AirQualityData,
  AirQualitySite,
  ForecastFrames,
  ForecastProductId,
  GeocodeResult,
  Hotspot,
  OutlookData,
  OutlookProduct,
  PointForecast,
  Ring,
  BlendVerification,
  SnowBlend,
  SnowPast,
  SmokeData,
  StormAlert,
  StormReport,
  TropicalData,
  TropicalStorm,
  WildfireIncident,
  WildfirePerimeter,
  WindModelId,
} from "../types";
import {
  ARCGIS_PAGE_SIZE,
  hotspotsUrl,
  incidentsUrl,
  parseHotspots,
  parseIncidents,
  parsePage,
  parsePerimeters,
  perimetersUrl,
} from "../wildfire";
import type { ResortWebcams, Webcam, WebcamFeed, WebcamImage } from "../webcams";
import { brownriceSnapshotUrl, brownriceWatchUrl } from "../webcams-brownrice";
import { hdrelayFrameUrl, hdrelayPosterUrl, hdrelayWatchUrl, parseHttpDate } from "../webcams-hdrelay";
import { parseRoundshotLocation, roundshotLatestUrl } from "../webcams-roundshot";
import { snowcomStillUrl } from "../webcams-snowcom";
import {
  camstreamerEmbedUrl,
  parseCamstreamerLocation,
  youtubeThumbUrl,
  youtubeWatchUrl,
  type YoutubeThumb,
} from "../webcams-youtube";

/**
 * Every upstream request, uncached and framework-free.
 *
 * `cached.ts` wraps these with `use cache` for the app; `scripts/check-sources.ts`
 * calls them directly to smoke-test each feed. Each one throws on failure —
 * never returns an empty result for an error — so a failure is never mistaken
 * for "no storms" and never baked into a cache entry.
 */

const TIMEOUT_MS = 15_000;
const DEFAULT_CONTACT = "https://github.com/tjones23/Outside";

/**
 * NWS rejects requests without an identifying User-Agent, and Nominatim's
 * usage policy asks for one — which is also why these calls can't come from
 * the browser, where User-Agent can't be set.
 */
export function userAgent(): string {
  const contact = process.env.OUTSIDE_CONTACT?.trim() || DEFAULT_CONTACT;
  return `Outside/1.0 (contact: ${contact})`;
}

export class UpstreamError extends Error {
  constructor(
    readonly url: string,
    readonly status: number | null,
    message: string,
  ) {
    super(message);
    this.name = "UpstreamError";
  }
}

async function get(url: string, accept: string, timeoutMs = TIMEOUT_MS, headers: Record<string, string> = {}): Promise<Response> {
  let response: Response;
  try {
    response = await fetch(url, {
      headers: { ...headers, "User-Agent": userAgent(), Accept: accept },
      signal: AbortSignal.timeout(timeoutMs),
      // Caching is `use cache`'s job; don't let fetch add a second layer.
      cache: "no-store",
    });
  } catch (error) {
    throw new UpstreamError(url, null, `${new URL(url).host}: ${(error as Error).message}`);
  }
  if (!response.ok) {
    throw new UpstreamError(url, response.status, `${new URL(url).host} answered ${response.status}`);
  }
  return response;
}

/** The NWS alert list, and each alert's zone URLs (for outlines the map service lacks). */
export interface AlertFeed {
  alerts: StormAlert[];
  zones: Record<string, string[]>;
}

export async function fetchAlertFeed(): Promise<AlertFeed> {
  const response = await get(NWS_ALERTS_URL, "application/geo+json");
  const json: unknown = await response.json();
  return { alerts: parseNwsAlerts(json), zones: Object.fromEntries(parseAffectedZones(json)) };
}

/** Outlines of zone-based alerts by CAP id, from NWS's map service. */
export async function fetchWwaOutlines(): Promise<Record<string, Ring[]>> {
  const response = await get(NWS_WWA_OUTLINES_URL, "application/geo+json, application/json");
  return Object.fromEntries(parseWwaOutlines(await response.json()));
}

/** One zone's simplified outline. A zone NWS doesn't know (404) has none. */
export async function fetchZoneOutline(zoneUrl: string): Promise<Ring[]> {
  if (!zoneUrl.startsWith("https://api.weather.gov/zones/")) return [];
  try {
    const response = await get(zoneUrl, "application/geo+json");
    return parseZoneOutline(await response.json());
  } catch (error) {
    if (error instanceof UpstreamError && error.status === 404) return [];
    throw error;
  }
}

/** At most this many zone lookups per alerts request; the rest wait for the next poll. */
export const MAX_ZONE_LOOKUPS = 120;
const ZONE_CONCURRENCY = 6;

/** `fn` over `items`, at most `limit` at a time, in order. */
export async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}

/**
 * Alerts with every outline that can be found. The outline sources are
 * best-effort: if the map service is down, alerts still list, they just
 * can't all be drawn. `loadZone` is injectable so the app can put a cache in
 * front of each zone; zone outlines practically never change.
 */
export async function joinOutlines(
  feed: AlertFeed,
  outlines: Record<string, Ring[]> | null,
  loadZone: (url: string) => Promise<Ring[] | null>,
): Promise<StormAlert[]> {
  const byCap = new Map(Object.entries(outlines ?? {}));
  const zonesOf = new Map(Object.entries(feed.zones));
  const needed = zonesStillNeeded(feed.alerts, byCap, zonesOf).slice(0, MAX_ZONE_LOOKUPS);
  const rings = await mapLimit(needed, ZONE_CONCURRENCY, loadZone);
  const byZone = new Map<string, Ring[]>();
  needed.forEach((zone, i) => {
    const r = rings[i];
    if (r && r.length > 0) byZone.set(zone, r);
  });
  return withOutlines(feed.alerts, byCap, zonesOf, byZone);
}

/** Every active alert, outlined — uncached, for `check:sources`. */
export async function fetchAlerts(): Promise<StormAlert[]> {
  const [feed, outlines] = await Promise.all([fetchAlertFeed(), fetchWwaOutlines().catch(() => null)]);
  return joinOutlines(feed, outlines, (url) => fetchZoneOutline(url).catch(() => null));
}

/**
 * One convective day of reports.
 *
 * A past day's file that doesn't exist (404) is a real "no file" — SPC only
 * publishes a dated file once the day has closed — and comes back empty.
 * Anything else that goes wrong throws.
 */
export async function fetchReportDay(date: string, isToday: boolean): Promise<StormReport[]> {
  try {
    const response = await get(reportsUrl(date, isToday), "text/csv, text/plain, */*");
    return parseSpcCsv(await response.text(), date);
  } catch (error) {
    if (!isToday && error instanceof UpstreamError && error.status === 404) return [];
    throw error;
  }
}

export async function fetchOutlook(product: OutlookProduct): Promise<OutlookData> {
  const response = await get(product.url, "application/geo+json, application/json");
  return buildOutlook(product, await response.json());
}

// --- Tropical -----------------------------------------------------------------

async function getJson(url: string): Promise<unknown> {
  const response = await get(url, "application/geo+json, application/json");
  return response.json();
}

/**
 * Active storms with their forecast, cone, coastal alerts and past track,
 * plus the 7-day outlook. A storm whose geometry fails still lists from
 * `CurrentStorms.json`; only that file and the layer list failing is an error.
 */
export async function fetchTropical(): Promise<TropicalData> {
  const [current, layerList] = await Promise.all([getJson(NHC_CURRENT_STORMS_URL), getJson(`${NHC_SERVICE_URL}?f=json`)]);
  const index = parseLayerIndex(layerList);
  const storms = parseCurrentStorms(current);

  const layer = async <T>(id: number | null | undefined, parse: (json: unknown) => T, empty: T): Promise<T> => {
    if (id === null || id === undefined) return empty;
    try {
      return parse(await getJson(layerQueryUrl(id)));
    } catch {
      return empty;
    }
  };
  const stormLayer = <T>(storm: TropicalStorm, name: StormLayer, parse: (json: unknown) => T, empty: T) =>
    layer(stormLayerId(index, storm.bin, name), parse, empty);

  const [filled, outlook, disturbances] = await Promise.all([
    Promise.all(
      storms.map(async (storm): Promise<TropicalStorm> => {
        const [forecast, track, cone, coastal, past] = await Promise.all([
          stormLayer(storm, "points", parseForecastPoints, []),
          stormLayer(storm, "track", parseTrack, []),
          stormLayer(storm, "cone", parseCone, []),
          stormLayer(storm, "coastal", parseCoastal, []),
          stormLayer(storm, "past", parsePastTrack, []),
        ]);
        return { ...storm, forecast, track, cone, coastal, past };
      }),
    ),
    layer(index.get(OUTLOOK_LAYERS.areas), parseOutlookAreas, []),
    layer(index.get(OUTLOOK_LAYERS.points), parseDisturbances, []),
  ]);
  return { storms: filled, outlook, disturbances };
}

// --- Wildfire -----------------------------------------------------------------

/** Past this many pages something is wrong with the query, not the fire season. */
const MAX_ARCGIS_PAGES = 10;

/**
 * Every feature an ArcGIS query matches, a page at a time. The services cap
 * each answer (2,000 features for WFIGS) and say when more are waiting.
 */
async function arcgisPages<T>(
  url: (offset: number) => string,
  parse: (features: ReturnType<typeof parsePage>["features"]) => T[],
): Promise<T[]> {
  const out: T[] = [];
  for (let page = 0; page < MAX_ARCGIS_PAGES; page++) {
    const { features, more } = parsePage(await getJson(url(page * ARCGIS_PAGE_SIZE)));
    out.push(...parse(features));
    if (!more || features.length === 0) return out;
  }
  throw new Error(`ArcGIS query still had more after ${MAX_ARCGIS_PAGES} pages`);
}

/** Active wildfires (NIFC WFIGS). */
export function fetchFireIncidents(): Promise<WildfireIncident[]> {
  return arcgisPages(incidentsUrl, parseIncidents);
}

/** Their mapped perimeters, simplified (NIFC WFIGS). */
export function fetchFirePerimeters(): Promise<WildfirePerimeter[]> {
  return arcgisPages(perimetersUrl, parsePerimeters);
}

/** VIIRS hotspots over North America, the last day. */
export function fetchHotspots(): Promise<Hotspot[]> {
  return arcgisPages(hotspotsUrl, parseHotspots);
}

/** One UTC day's HMS smoke, or null when NOAA hasn't published that day (404). */
export async function fetchSmokeDay(date: string): Promise<SmokeData | null> {
  try {
    const response = await get(smokeUrl(date), "application/vnd.google-earth.kml+xml, text/xml, */*", 30_000);
    return { date, plumes: sortPlumes(parseSmokeKml(await response.text())) };
  } catch (error) {
    if (error instanceof UpstreamError && error.status === 404) return null;
    throw error;
  }
}

/**
 * Today's smoke analysis, or yesterday's until today's has any plumes — the
 * day's file appears, then fills, some hours into the UTC day. Uncached, for
 * `check:sources`.
 */
export async function fetchSmoke(now: Date): Promise<SmokeData> {
  const today = await fetchSmokeDay(utcDate(now));
  if (today && today.plumes.length > 0) return today;
  const yesterday = await fetchSmokeDay(utcDate(now, 1));
  return yesterday ?? today ?? { date: utcDate(now), plumes: [] };
}

// --- Air quality --------------------------------------------------------------

/** One hour's AirNow observations, or null when that hour isn't published yet (404). */
export async function fetchAirNowHour(hour: string): Promise<AirQualitySite[] | null> {
  try {
    const response = await get(airNowUrl(hour), "text/plain, text/csv, */*", 30_000);
    return parseAirNow(await response.text(), hour);
  } catch (error) {
    if (error instanceof UpstreamError && error.status === 404) return null;
    throw error;
  }
}

/** How far back to look for the newest hour: files land one to two hours late. */
export const AIRNOW_LOOKBACK_HOURS = 4;

/** The newest published hour of AirNow observations. Uncached, for `check:sources`. */
export async function fetchAirQuality(now: Date): Promise<AirQualityData> {
  for (let ago = 1; ago <= AIRNOW_LOOKBACK_HOURS; ago++) {
    const hour = airNowHour(now, ago);
    const sites = await fetchAirNowHour(hour);
    if (sites) return { hour: hourIso(hour), sites };
  }
  throw new Error(`AirNow has no observations for the last ${AIRNOW_LOOKBACK_HOURS} hours`);
}

// --- Forecast animations -----------------------------------------------------

/** Every valid time NDFD lists for one WMS layer. */
export async function fetchNdfdTimes(layer: string): Promise<string[]> {
  const response = await get(NDFD_CAPABILITIES_URL, "application/vnd.ogc.wms_xml, text/xml, */*", 45_000);
  const times = parseNdfdTimes(await response.text(), layer);
  if (times.length === 0) throw new Error(`NDFD lists no times for ${layer}`);
  return times;
}

/** One NDFD forecast tile, as a PNG. */
export async function fetchNdfdTile(layer: string, validTime: string, z: number, x: number, y: number): Promise<Uint8Array> {
  const url = ndfdGetMapUrl(layer, validTime, z, x, y);
  const response = await get(url, "image/png");
  // A WMS reports a bad request as a 200 with an XML error document.
  if (!response.headers.get("content-type")?.startsWith("image/")) {
    throw new UpstreamError(url, response.status, "NDFD answered without an image");
  }
  return new Uint8Array(await response.arrayBuffer());
}

/** HRRR frames: one small JSON per forecast hour. A few missing is fine; all missing isn't. */
export async function fetchHrrrFrames(): Promise<ForecastFrames> {
  const metas = await Promise.all(
    HRRR_MINUTES.map(async (minute) => {
      try {
        return parseHrrrMeta(minute, await getJson(hrrrMetaUrl(minute)));
      } catch {
        return null;
      }
    }),
  );
  const frames = buildHrrrFrames(metas);
  if (frames.frames.length === 0) throw new Error("IEM has no HRRR frames right now");
  return frames;
}

/** A product's frames as of `now` — uncached, for `check:sources`. */
export async function fetchForecast(id: ForecastProductId, now: number): Promise<ForecastFrames> {
  const product = forecastProduct(id);
  if (product.ecmwf) throw new Error("ECMWF frames come from this server's ECMWF store, not a fetch");
  if (!product.ndfd) return fetchHrrrFrames();
  return buildNdfdFrames(product, pickNdfdTimes(await fetchNdfdTimes(product.ndfd.layer), now));
}

/**
 * One gzipped MRMS GRIB2 file, or null if NCEP doesn't have it — not
 * published yet (they land a minute or two after their time) or already
 * rolled off (NCEP keeps about a day).
 */
export async function fetchMrmsFile(product: MrmsProduct, time: number): Promise<Uint8Array | null> {
  try {
    const response = await get(mrmsFileUrl(product, time), "application/octet-stream, */*", 30_000);
    return new Uint8Array(await response.arrayBuffer());
  } catch (error) {
    if (error instanceof UpstreamError && error.status === 404) return null;
    throw error;
  }
}

/** NOMADS answers 404 for a file not there yet, and 403 for a run directory not there yet. */
const isMissing = (error: unknown) => error instanceof UpstreamError && (error.status === 404 || error.status === 403);

/** True once NCEP has published all of a model run's files. */
export async function fetchWindRunPublished(model: WindModelId, run: number): Promise<boolean> {
  try {
    const response = await get(windRunCheckUrl(model, run), "text/plain, */*");
    await response.arrayBuffer();
    return true;
  } catch (error) {
    if (isMissing(error)) return false;
    throw error;
  }
}

/** One forecast hour's 10 m winds as GRIB2, or null if NOMADS doesn't have it. */
export async function fetchWindFile(model: WindModelId, run: number, hour: number): Promise<Uint8Array | null> {
  try {
    // The filter cuts the file on request: a few seconds for HRRR's full grid.
    const response = await get(windFileUrl(model, run, hour), "application/octet-stream, */*", 60_000);
    return new Uint8Array(await response.arrayBuffer());
  } catch (error) {
    if (isMissing(error)) return null;
    throw error;
  }
}

/**
 * One step's `.index` from ECMWF's open data, or null if it isn't there — the
 * run isn't published yet, or has rolled off (the portal keeps a few days).
 */
export async function fetchEcmwfIndex(run: number, step: number): Promise<string | null> {
  try {
    const response = await get(`${ecmwfFileStem(run, step)}.index`, "application/json, text/plain, */*", 30_000);
    return await response.text();
  } catch (error) {
    if (isMissing(error)) return null;
    throw error;
  }
}

/** One field of a step's GRIB2 file, by the byte range its index gives. */
export async function fetchEcmwfField(run: number, step: number, range: ByteRange): Promise<Uint8Array> {
  const url = `${ecmwfFileStem(run, step)}.grib2`;
  const response = await get(url, "application/octet-stream, */*", 60_000, {
    Range: `bytes=${range.offset}-${range.offset + range.length - 1}`,
  });
  // A server that ignores Range answers 200 with the whole ~120 MB file: drop it unread.
  if (response.status !== 206) {
    await response.body?.cancel();
    throw new UpstreamError(url, response.status, `${new URL(url).host} ignored the byte range`);
  }
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.length !== range.length) {
    throw new UpstreamError(url, response.status, `${new URL(url).host} sent ${bytes.length} bytes, not the ${range.length} asked for`);
  }
  return bytes;
}

// --- A place's 7-day forecast --------------------------------------------------

/** Which NWS office and grid cell cover a spot. */
export async function fetchPoint(lat: number, lon: number): Promise<PointInfo> {
  const response = await get(pointsUrl(lat, lon), "application/geo+json");
  return parsePoint(await response.json());
}

/** `url` comes from `fetchPoint`; anything off the NWS API is refused rather than fetched. */
async function getNws(url: string): Promise<unknown> {
  if (!isNwsUrl(url)) throw new UpstreamError(url, null, `not an NWS API URL: ${url}`);
  const response = await get(url, "application/geo+json");
  return response.json();
}

export async function fetchPeriods(forecastUrl: string): Promise<PeriodForecast> {
  return parsePeriods(await getNws(forecastUrl));
}

export async function fetchGridAmounts(gridUrl: string): Promise<GridAmounts> {
  return parseGridAmounts(await getNws(gridUrl));
}

/**
 * Per-visitor and site-wide ceilings on forecast lookups. Each new spot is
 * up to three NWS requests under this server's shared identity, and the
 * coordinates come from the browser, so without these anyone could walk the
 * map one cache miss at a time. Opening a place counts once, as does each
 * non-ski row of the saved places list (for its current conditions); both
 * re-poll every 15 minutes.
 */
const POINT_VISITOR_WINDOW_MS = 10 * 60 * 1000;
const POINT_VISITOR_MAX = 60;
const POINT_GLOBAL_WINDOW_MS = 60 * 60 * 1000;
const POINT_GLOBAL_MAX = 1000;
const pointVisitorLimiter = createRateLimiterState();
const pointGlobalLimiter = createRateLimiterState();

/** `visitorKey` identifies the caller (their address); checked before the cache. */
export function pointForecastAllowed(visitorKey: string, now = Date.now()): boolean {
  const global = recordHit(pointGlobalLimiter, "*", now, POINT_GLOBAL_WINDOW_MS, POINT_GLOBAL_MAX);
  const visitor = recordHit(pointVisitorLimiter, visitorKey, now, POINT_VISITOR_WINDOW_MS, POINT_VISITOR_MAX);
  return global && visitor;
}

/** A spot's forecast, uncached — for `check:sources`. */
export async function fetchPointForecast(lat: number, lon: number, now: number): Promise<PointForecast> {
  const point = await fetchPoint(lat, lon);
  const [periods, grid] = await Promise.all([fetchPeriods(point.forecastUrl), fetchGridAmounts(point.gridUrl)]);
  return { place: point.place, updated: periods.updated, days: buildDays(periods, grid, now), amountsMissing: false };
}

// --- Snow blend (Open-Meteo) -------------------------------------------------------

/**
 * Open-Meteo's free tier allows under 10,000 calls a day, and counts a
 * request with many variables, many days or ensemble members as several. A
 * place's blend is 11 requests, cached for one to six hours by model, plus
 * 8 for its verification, cached for six hours and shared by every place
 * that uses the same gauges — so this many a day is far more than a handful
 * of places need. It's here so a runaway can never get this server's
 * address blocked.
 */
const OPEN_METEO_DAY_MS = 24 * 60 * 60 * 1000;
const OPEN_METEO_DAILY_REQUESTS = 1500;
const openMeteoBudget = createRateLimiterState();
const OPEN_METEO_TIMEOUT_MS = 30_000;

async function openMeteo(url: string): Promise<unknown> {
  if (!recordHit(openMeteoBudget, "*", Date.now(), OPEN_METEO_DAY_MS, OPEN_METEO_DAILY_REQUESTS)) {
    throw new UpstreamError(url, null, "Open-Meteo: this server's daily request budget is used up");
  }
  const response = await get(url, "application/json", OPEN_METEO_TIMEOUT_MS);
  return response.json();
}

/**
 * One model's run for a spot, its temperatures corrected to `elevationM`
 * when given. Ensemble answers are large, so this waits longer than other
 * feeds.
 */
export async function fetchModelRun(
  model: BlendModel,
  lat: number,
  lon: number,
  past = false,
  elevationM: number | null = null,
): Promise<ModelRun> {
  const url = past ? pastModelUrl(model, lat, lon, elevationM) : modelUrl(model, lat, lon, elevationM);
  return parseModelRun(model, await openMeteo(url));
}

export const VERIFY_MODELS = VERIFY_MODEL_KEYS.map((key) => BLEND_MODELS.find((m) => m.key === key)!);

/** A verification gauge, as Open-Meteo is asked about it. */
export interface GaugePoint {
  lat: number;
  lon: number;
  elevationM: number;
}

export const gaugePoint = (s: SnotelStation): GaugePoint => ({ lat: s.lat, lon: s.lon, elevationM: s.elevationFt * 0.3048 });

/** One model's previous runs at every gauge, in their order. */
export async function fetchPreviousRuns(model: BlendModel, points: GaugePoint[]): Promise<PreviousRuns[]> {
  return parsePreviousRuns(await openMeteo(previousRunsUrl(model, points)), points.length);
}

export const TYPE_MODEL = BLEND_MODELS.find((m) => m.key === TYPE_MODEL_KEY)!;

/** The snow-type model's last month of hours at every gauge, in their order. */
export async function fetchGaugeHindcasts(points: GaugePoint[]): Promise<DeterministicRun[]> {
  return parseGaugeHindcasts(TYPE_MODEL, await openMeteo(gaugeHindcastUrl(TYPE_MODEL, points)), points.length);
}

/** The gauges' hourly depth over the verification window, by station id. Slower than the daily readings, so its own request. */
export async function fetchGaugeDepths(ids: string[], now: number): Promise<Map<string, StationSeries>> {
  const response = await get(verificationDepthUrl(ids, now, VERIFY_DAYS), "application/json", SNOTEL_TIMEOUT_MS);
  return parseData(await response.json());
}

/** The gauges' midnight readings over the verification window, by station id. */
export async function fetchGaugeData(ids: string[], now: number): Promise<Map<string, StationSeries>> {
  const response = await get(verificationDataUrl(ids, now, VERIFY_DAYS), "application/json", SNOTEL_TIMEOUT_MS);
  return parseData(await response.json());
}

/** A spot's verification, uncached — for `check:sources`. Null with no gauge near. */
export async function fetchVerification(lat: number, lon: number, targetFt: number, now: number): Promise<BlendVerification | null> {
  const near = verificationStations(await fetchSnotelStations(), lat, lon, targetFt);
  if (near.length === 0) return null;
  const points = near.map((n) => gaugePoint(n.station));
  const [data, depths, hindcasts, runs] = await Promise.all([
    fetchGaugeData(near.map((n) => n.station.id), now),
    fetchGaugeDepths(near.map((n) => n.station.id), now).catch((error: unknown) => {
      console.error(`[outside] hourly gauge depth failed: ${error instanceof Error ? error.message : String(error)}`);
      return null;
    }),
    fetchGaugeHindcasts(points).catch((error: unknown) => {
      console.error(`[outside] ${TYPE_MODEL.key} gauge hindcast failed: ${error instanceof Error ? error.message : String(error)}`);
      return null;
    }),
    Promise.all(
      VERIFY_MODELS.map((m) =>
        fetchPreviousRuns(m, points).catch((error: unknown) => {
          console.error(`[outside] previous ${m.key} runs failed: ${error instanceof Error ? error.message : String(error)}`);
          return null;
        }),
      ),
    ),
  ]);
  const verification = verify(
    near.map((n) => ({ ...n, water: dailyWater(data.get(n.station.id)) })),
    VERIFY_MODELS.map((m, i) => ({ key: m.key, runs: near.map((_, s) => runs[i]?.[s] ?? null) })),
    targetFt,
    now,
  );
  const type = learnType(
    near.map((n, s) => ({ station: n.station, changes: dailyChanges(data.get(n.station.id), depths?.get(n.station.id)?.get("SNWD"), n.station.utcOffset), hindcast: hindcasts?.[s] ?? null })),
    now,
    TYPE_MODEL.key,
  );
  return verification && { ...verification, type };
}

/** Per-visitor and site-wide ceilings on blend lookups; each is up to 11 upstream requests, plus verification's. */
const BLEND_VISITOR_WINDOW_MS = 10 * 60 * 1000;
const BLEND_VISITOR_MAX = 30;
const BLEND_GLOBAL_WINDOW_MS = 60 * 60 * 1000;
const BLEND_GLOBAL_MAX = 300;
const blendVisitorLimiter = createRateLimiterState();
const blendGlobalLimiter = createRateLimiterState();

export function snowBlendAllowed(visitorKey: string, now = Date.now()): boolean {
  const global = recordHit(blendGlobalLimiter, "*", now, BLEND_GLOBAL_WINDOW_MS, BLEND_GLOBAL_MAX);
  const visitor = recordHit(blendVisitorLimiter, visitorKey, now, BLEND_VISITOR_WINDOW_MS, BLEND_VISITOR_MAX);
  return global && visitor;
}

/** A spot's snow blend, uncached — for `check:sources`. */
export async function fetchSnowBlend(
  lat: number,
  lon: number,
  now: number,
  elevationFt: number | null = null,
  bands: BandRequest[] = [],
): Promise<SnowBlend> {
  const elevationM = elevationFt === null ? null : elevationFt * 0.3048;
  const results = await Promise.allSettled(BLEND_MODELS.map((m) => fetchModelRun(m, lat, lon, false, elevationM)));
  const runs = results.flatMap((r) => (r.status === "fulfilled" ? [r.value] : []));
  const failed = BLEND_MODELS.filter((_, i) => results[i].status === "rejected").map((m) => m.key);
  if (runs.length === 0) throw (results[0] as PromiseRejectedResult).reason;
  const here = runs.find((r) => r.elevation !== null)?.elevation;
  const verification = here == null ? null : await fetchVerification(lat, lon, here / 0.3048, now);
  return buildBlend(runs, now, failed, { verification, bands });
}

// --- Past snow (Open-Meteo hindcast + SNOTEL) ----------------------------------------

export const PAST_MODELS = PAST_MODEL_KEYS.map((key) => BLEND_MODELS.find((m) => m.key === key)!);

/** Per-visitor and site-wide ceilings on past-snow lookups; each is up to four Open-Meteo requests and two to SNOTEL. */
const PAST_VISITOR_WINDOW_MS = 10 * 60 * 1000;
const PAST_VISITOR_MAX = 30;
const PAST_GLOBAL_WINDOW_MS = 60 * 60 * 1000;
const PAST_GLOBAL_MAX = 300;
const pastVisitorLimiter = createRateLimiterState();
const pastGlobalLimiter = createRateLimiterState();

export function snowPastAllowed(visitorKey: string, now = Date.now()): boolean {
  const global = recordHit(pastGlobalLimiter, "*", now, PAST_GLOBAL_WINDOW_MS, PAST_GLOBAL_MAX);
  const visitor = recordHit(pastVisitorLimiter, visitorKey, now, PAST_VISITOR_WINDOW_MS, PAST_VISITOR_MAX);
  return global && visitor;
}

/** AWDB answers for every station at once are slow; give them as long as Open-Meteo's ensembles. */
const SNOTEL_TIMEOUT_MS = 30_000;

/** Every active SNOTEL station. */
export async function fetchSnotelStations(): Promise<SnotelStation[]> {
  const response = await get(stationsUrl(), "application/json", SNOTEL_TIMEOUT_MS);
  return parseStations(await response.json());
}

/**
 * A resort's snow report and lift and trail status, from whatever its own
 * site reads (see `resort-conditions.ts`). Each half stands alone — a resort
 * mid-deploy on one page still shows the other — but both failing is an
 * error. Within one call each URL is fetched once, since several platforms
 * serve both halves from the same response.
 */
export async function fetchResortConditions(site: ConditionsSite, now = Date.now()): Promise<ResortConditions> {
  const responses = new Map<string, Promise<string>>();
  const text = (url: string, accept: string) => {
    let p = responses.get(url);
    if (!p) {
      p = get(url, accept).then((r) => r.text());
      responses.set(url, p);
    }
    return p;
  };
  const html = (url: string) => text(url, "text/html");
  const json = async (url: string): Promise<unknown> => {
    const body = await text(url, "application/json");
    try {
      return JSON.parse(body);
    } catch {
      throw new UpstreamError(url, null, `${new URL(url).host}: answered with something other than JSON`);
    }
  };
  // A parse failure names the host, like a fetch failure does.
  const parsed = async <T>(host: string, run: () => Promise<T>): Promise<T> => {
    try {
      return await run();
    } catch (error) {
      if (error instanceof UpstreamError) throw error;
      throw new UpstreamError(host, null, `${new URL(host).host}: ${(error as Error).message}`);
    }
  };

  const src = site.source;
  const tz = site.timeZone;
  let snowP: Promise<SnowReport>;
  let terrainP: Promise<TerrainStatus>;
  switch (src.kind) {
    case "vail":
      snowP = parsed(site.snowReportUrl, async () => parseSnowReport(await html(site.snowReportUrl)));
      terrainP = parsed(site.terrainUrl, async () => parseTerrainStatus(await html(site.terrainUrl)));
      break;
    case "powdr":
      snowP = parsed(src.api, async () => parsePowdrSnow(await json(powdrSnowUrl(src.api))));
      terrainP = parsed(src.api, async () => {
        const [lifts, trails] = await Promise.all([json(powdrLiftsUrl(src.api)), json(powdrTrailsUrl(src.api))]);
        return parsePowdrTerrain(lifts, trails);
      });
      break;
    case "mtnpowder": {
      const configUrl = mtnfeedConfigUrl(src.feed);
      const feed = parsed(configUrl, async () => json(mtnpowderFeedUrl(parseMtnfeedConfig(await json(configUrl)))));
      snowP = parsed("https://mtnpowder.com", async () => parseMtnpowderSnow(await feed));
      terrainP = parsed("https://mtnpowder.com", async () => parseMtnpowderTerrain(await feed, now, tz));
      break;
    }
    case "aspen": {
      const snowUrl = aspenSnowUrl(src.mountain);
      snowP = parsed(snowUrl, async () => parseAspenSnow(await json(snowUrl), tz));
      terrainP = parsed(snowUrl, async () => {
        const [snow, grooming] = await Promise.all([json(snowUrl), json(aspenGroomingUrl(src.mountain))]);
        return parseAspenTerrain(snow, grooming, tz);
      });
      break;
    }
    case "telluride":
      snowP = parsed(TELLURIDE_URL, async () => parseTellurideSnow(await html(TELLURIDE_URL), tz));
      terrainP = parsed(TELLURIDE_URL, async () => parseTellurideTerrain(await html(TELLURIDE_URL), tz));
      break;
    case "loveland":
      snowP = parsed(LOVELAND_SNOW_URL, async () => parseLovelandSnow(await html(LOVELAND_SNOW_URL), tz));
      terrainP = parsed(LOVELAND_TERRAIN_URL, async () => {
        const [terrain, snow] = await Promise.all([html(LOVELAND_TERRAIN_URL), html(LOVELAND_SNOW_URL)]);
        return parseLovelandTerrain(terrain, snow, tz);
      });
      break;
    case "powderhorn":
      snowP = parsed(POWDERHORN_URL, async () => parsePowderhornSnow(await html(POWDERHORN_URL)));
      terrainP = parsed(POWDERHORN_URL, async () => parsePowderhornTerrain(await html(POWDERHORN_URL)));
      break;
    case "wolfcreek":
      snowP = parsed(WOLF_CREEK_URL, async () => parseWolfCreekSnow(await html(WOLF_CREEK_URL), tz));
      terrainP = parsed(WOLF_CREEK_URL, async () => parseWolfCreekTerrain(await html(WOLF_CREEK_URL), tz));
      break;
  }

  const [snow, terrain] = await Promise.allSettled([snowP, terrainP]);
  if (snow.status === "rejected" && terrain.status === "rejected") throw snow.reason;
  const errors = [snow, terrain].flatMap((r) => (r.status === "rejected" ? [String((r.reason as Error).message)] : []));
  return {
    resortId: site.resortId,
    name: site.name,
    snowReportUrl: site.snowReportUrl,
    terrainUrl: site.terrainUrl,
    snow: snow.status === "fulfilled" ? snow.value : null,
    terrain: terrain.status === "fulfilled" ? terrain.value : null,
    errors,
  };
}

/** Every station's latest depth. A state that fails is left out; all failing is an error. */
export async function fetchSnotelDepths(stations: SnotelStation[], now: number): Promise<SnotelDepth[]> {
  const states = [...new Set(stations.map((s) => s.id.split(":")[1]))];
  const results = await Promise.allSettled(
    states.map(async (state) => {
      const response = await get(latestDepthsUrl(state, now), "application/json", SNOTEL_TIMEOUT_MS);
      return parseData(await response.json());
    }),
  );
  const data = new Map(results.flatMap((r) => (r.status === "fulfilled" ? [...r.value] : [])));
  if (data.size === 0 && results.length > 0) throw (results.find((r) => r.status === "rejected") as PromiseRejectedResult).reason;
  return buildDepths(stations, data);
}

const SNOWPACK_CONCURRENCY = 6;

/**
 * Every station's latest snow water and that day's median, in batches of
 * 30 stations, a few at a time; a batch that fails gets one more try. A
 * state with a batch that still fails is named in `missing` (its other
 * batches still show); every batch failing is an error.
 */
export async function fetchSnowpack(stations: SnotelStation[], now: number): Promise<SnowpackData> {
  const batches = snowpackBatches(stations);
  const load = async (ids: string[]) => {
    const response = await get(snowpackUrl(ids, now), "application/json", SNOTEL_TIMEOUT_MS);
    return parseSnowpack(await response.json());
  };
  const results = await mapLimit(batches, SNOWPACK_CONCURRENCY, async ({ ids }) => {
    try {
      return { ok: true as const, value: await load(ids).catch(() => load(ids)) };
    } catch (error) {
      return { ok: false as const, error };
    }
  });
  const readings = new Map(results.flatMap((r) => (r.ok ? [...r.value] : [])));
  const failed = results.flatMap((r) => (r.ok ? [] : [r]));
  if (failed.length === results.length && failed.length > 0) throw failed[0].error;
  const missing = [...new Set(batches.filter((_, i) => !results[i].ok).map((b) => b.state))].sort();
  return { stations: buildSnowpack(stations, readings, now), missing };
}

/** One station's last 17 midnight readings and last day of hourly ones, depth and water. */
export async function fetchSnotelStation(id: string, now: number): Promise<{ daily?: StationSeries; hourly?: StationSeries }> {
  const [daily, hourly] = await Promise.all(
    (["DAILY", "HOURLY"] as const).map(async (duration) => {
      const response = await get(stationDataUrl(id, duration, now), "application/json");
      return parseData(await response.json()).get(id);
    }),
  );
  return { daily, hourly };
}

/** A spot's past snow, uncached — for `check:sources`. */
export async function fetchSnowPast(lat: number, lon: number, now: number): Promise<SnowPast> {
  const results = await Promise.allSettled(PAST_MODELS.map((m) => fetchModelRun(m, lat, lon, true)));
  const runs = results.flatMap((r) => (r.status === "fulfilled" ? [r.value] : []));
  const failed = PAST_MODELS.filter((_, i) => results[i].status === "rejected").map((m) => m.key);
  if (runs.length === 0) throw (results[0] as PromiseRejectedResult).reason;
  const near = nearestStation(await fetchSnotelStations(), lat, lon, null);
  let snotel = null;
  if (near) {
    const { daily, hourly } = await fetchSnotelStation(near.station.id, now);
    snotel = buildReport(near.station, near.miles, daily, hourly);
  }
  return { ...buildPast(runs, now, failed), snotel };
}

/**
 * Nominatim allows at most one request per second from a client. Requests
 * are queued and sent one at a time, a little over a second apart; a queue
 * that's already backed up rejects rather than waiting indefinitely.
 */
const GEOCODE_SPACING_MS = 1100;
const GEOCODE_MAX_QUEUE = 5;
let geocodeChain: Promise<unknown> = Promise.resolve();
let geocodeQueued = 0;
let lastGeocodeAt = 0;

export class GeocodeBusyError extends Error {
  constructor() {
    super("Too many place searches at once — try again in a moment.");
    this.name = "GeocodeBusyError";
  }
}

/** Checked before a search reaches the cache, so "busy" is never cached. */
export function geocodeQueueFull(): boolean {
  return geocodeQueued >= GEOCODE_MAX_QUEUE;
}

/**
 * Per-visitor and site-wide ceilings on place search, on top of the queue
 * above. The queue only smooths bursts; without this one visitor could send
 * a search every second all day under this server's shared Nominatim
 * identity, which Nominatim bans for. The global ceiling is a backstop if
 * many different addresses are used at once.
 */
const GEOCODE_VISITOR_WINDOW_MS = 10 * 60 * 1000;
const GEOCODE_VISITOR_MAX = 10;
const GEOCODE_GLOBAL_WINDOW_MS = 60 * 60 * 1000;
const GEOCODE_GLOBAL_MAX = 300;
const geocodeVisitorLimiter = createRateLimiterState();
const geocodeGlobalLimiter = createRateLimiterState();

/** `visitorKey` identifies the caller (their address); checked before the queue and cache. */
export function geocodeAllowed(visitorKey: string, now = Date.now()): boolean {
  const global = recordHit(geocodeGlobalLimiter, "*", now, GEOCODE_GLOBAL_WINDOW_MS, GEOCODE_GLOBAL_MAX);
  const visitor = recordHit(geocodeVisitorLimiter, visitorKey, now, GEOCODE_VISITOR_WINDOW_MS, GEOCODE_VISITOR_MAX);
  return global && visitor;
}

export function fetchGeocode(query: string): Promise<GeocodeResult[]> {
  if (geocodeQueueFull()) return Promise.reject(new GeocodeBusyError());
  geocodeQueued++;

  const run = async () => {
    const wait = lastGeocodeAt + GEOCODE_SPACING_MS - Date.now();
    if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
    lastGeocodeAt = Date.now();
    try {
      const response = await get(nominatimUrl(query), "application/json");
      return parseNominatim(await response.json());
    } finally {
      geocodeQueued--;
    }
  };

  const result = geocodeChain.then(run, run);
  geocodeChain = result.catch(() => undefined);
  return result;
}

/**
 * CDOT's COtrip key (`COTRIP_API_KEY`), or null. The road feeds are the one
 * upstream that needs a key, so they're optional: without one, `/api/roads`
 * says so and the resort pages leave the section out. Read on the server
 * only — the key rides in the query string and must never reach a browser.
 */
export function cotripKey(): string | null {
  return process.env.COTRIP_API_KEY?.trim() || null;
}

const COTRIP_TIMEOUT_MS = 30_000;
/**
 * COtrip pages at 100 records. Most feeds are a few pages; the fleet feed
 * behind `snowPlows` — every CDOT vehicle — is about 36. This only stops a
 * runaway.
 */
const COTRIP_MAX_PAGES: Partial<Record<CotripFeed, number>> = { snowPlows: 60 };
const COTRIP_DEFAULT_MAX_PAGES = 20;

/** Every page of one COtrip feed, as one FeatureCollection. */
export async function fetchCotripFeed(feed: CotripFeed, apiKey: string): Promise<{ type: "FeatureCollection"; features: unknown[] }> {
  const features: unknown[] = [];
  let offset: string | null = null;
  const maxPages = COTRIP_MAX_PAGES[feed] ?? COTRIP_DEFAULT_MAX_PAGES;
  for (let page = 0; page < maxPages; page++) {
    let response: Response;
    try {
      response = await get(cotripUrl(feed, apiKey, offset), "application/json", COTRIP_TIMEOUT_MS);
    } catch (error) {
      // Keep the key out of anything that might be logged.
      if (error instanceof UpstreamError) throw new UpstreamError(`${COTRIP_BASE}/${feed}`, error.status, error.message);
      throw error;
    }
    const list = ((await response.json()) as { features?: unknown })?.features;
    if (!Array.isArray(list)) {
      throw new UpstreamError(`${COTRIP_BASE}/${feed}`, response.status, `COtrip ${feed}: not a feature collection`);
    }
    features.push(...list);
    const next = nextOffset(response.headers.get("next-offset"));
    if (!next || next === offset || list.length === 0) break;
    offset = next;
  }
  return { type: "FeatureCollection", features };
}

function settledValue<T>(result: PromiseSettledResult<T>): T | null {
  return result.status === "fulfilled" ? result.value : null;
}

/**
 * Road conditions (with their lines, simplified), incidents, planned events
 * and travel times, parsed. A feed that fails comes back null and the rest
 * still do; only all four failing is an error.
 */
export async function fetchRoadFeeds(apiKey: string, now: number): Promise<RoadFeeds> {
  const [conditions, incidents, planned, destinations] = await Promise.allSettled([
    fetchCotripFeed("roadConditions", apiKey).then(parseRoadConditions),
    fetchCotripFeed("incidents", apiKey).then(parseRoadIncidents),
    fetchCotripFeed("plannedEvents", apiKey).then((json) => parsePlannedEvents(json, now)),
    fetchCotripFeed("destinations", apiKey).then(parseDestinations),
  ]);
  const settled = [conditions, incidents, planned, destinations];
  if (settled.every((r) => r.status === "rejected")) throw (conditions as PromiseRejectedResult).reason;
  for (const r of settled) {
    if (r.status === "rejected") console.error(`[outside] COtrip feed failed: ${(r.reason as Error).message}`);
  }
  return {
    segments: settledValue(conditions),
    incidents: settledValue(incidents),
    planned: settledValue(planned),
    travel: settledValue(destinations),
  };
}

/** Each Colorado resort's drive — uncached, for `check:sources`. */
export async function fetchRoads(apiKey: string, now: number): Promise<RoadsData> {
  return buildRoads(await fetchRoadFeeds(apiKey, now));
}

/** CDOT's road weather stations that are working and reporting. */
export async function fetchRoadWeather(apiKey: string, now: number): Promise<RoadWeatherStation[]> {
  return parseWeatherStations(await fetchCotripFeed("weatherStations", apiKey), now);
}

/**
 * Snowplows out on the road. The feed is CDOT's whole fleet, ~36 pages and
 * a couple of MB, of which a few dozen plows are driving: hence its own,
 * longer-lived cache entry.
 */
export async function fetchPlows(apiKey: string, now: number): Promise<Snowplow[]> {
  return parsePlows(await fetchCotripFeed("snowPlows", apiKey), now);
}

/**
 * A GET whose status and headers the caller looks at itself, body unread: a
 * redirect isn't followed, and any status comes back. Not HEAD, which
 * HDRelay's image server answers with a 500.
 */
async function peek(url: string): Promise<Response> {
  let response: Response;
  try {
    response = await fetch(url, {
      redirect: "manual",
      headers: { "User-Agent": userAgent() },
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: "no-store",
    });
  } catch (error) {
    throw new UpstreamError(url, null, `${new URL(url).host}: ${(error as Error).message}`);
  }
  await response.body?.cancel();
  return response;
}

/** Where `url` redirects to. Throws when it answers anything but a redirect. */
async function redirectTarget(url: string): Promise<string> {
  const response = await peek(url);
  const location = response.headers.get("location");
  if (response.status < 300 || response.status >= 400 || !location) {
    throw new UpstreamError(url, response.status, `${new URL(url).host} answered ${response.status}, not a redirect`);
  }
  return new URL(location, url).href;
}

/** The image at `url`, headers only; null when it's missing. Throws on anything else that isn't an image. */
async function imageAt(url: string): Promise<Response | null> {
  const response = await peek(url);
  if (response.status === 404) return null;
  const type = response.headers.get("content-type") ?? "";
  if (!response.ok || !type.startsWith("image/")) {
    throw new UpstreamError(url, response.status, `${new URL(url).host} answered ${response.status} ${type}`.trim());
  }
  return response;
}

/** A live stream's thumbnail: full size where YouTube has one. Throws when it has neither. */
async function youtubeImage(video: string): Promise<string> {
  for (const size of ["maxresdefault_live", "hqdefault_live"] satisfies YoutubeThumb[]) {
    const url = youtubeThumbUrl(video, size);
    if (await imageAt(url)) return url;
  }
  throw new UpstreamError(youtubeWatchUrl(video), 404, `YouTube has no live thumbnail for ${video}`);
}

async function readWebcam(cam: Webcam, timeZone: string): Promise<WebcamImage> {
  const { name, source } = cam;
  switch (source.kind) {
    case "roundshot": {
      const url = roundshotLatestUrl(source.cam);
      const location = await redirectTarget(url);
      let latest: { imageUrl: string; takenAt: number };
      try {
        latest = parseRoundshotLocation(location, timeZone);
      } catch (error) {
        throw new UpstreamError(url, null, `backend.roundshot.com: ${(error as Error).message}`);
      }
      return { name, provider: "roundshot", ...latest, watchUrl: source.page ?? null };
    }
    case "hdrelay": {
      const url = hdrelayPosterUrl(source.cam);
      if (!(await imageAt(url))) throw new UpstreamError(url, 404, `HDRelay has no ${source.cam}`);
      return { name, provider: "hdrelay", imageUrl: url, takenAt: null, watchUrl: hdrelayWatchUrl(source.cam) };
    }
    case "hdrelay-frames": {
      const url = hdrelayFrameUrl(source.camera, source.profile);
      const image = await imageAt(url);
      if (!image) throw new UpstreamError(url, 404, `HDRelay has no frames for ${source.camera}`);
      return { name, provider: "hdrelay", imageUrl: url, takenAt: parseHttpDate(image.headers.get("last-modified")), watchUrl: null };
    }
    case "youtube":
      return { name, provider: "youtube", imageUrl: await youtubeImage(source.video), takenAt: null, watchUrl: youtubeWatchUrl(source.video) };
    case "camstreamer": {
      const url = camstreamerEmbedUrl(source.embed);
      const location = await redirectTarget(url);
      let video: string;
      try {
        video = parseCamstreamerLocation(location);
      } catch (error) {
        throw new UpstreamError(url, null, `camstreamer.com: ${(error as Error).message}`);
      }
      return { name, provider: "youtube", imageUrl: await youtubeImage(video), takenAt: null, watchUrl: youtubeWatchUrl(video) };
    }
    case "brownrice": {
      const url = brownriceSnapshotUrl(source.cam);
      if (!(await imageAt(url))) throw new UpstreamError(url, 404, `Brownrice has no ${source.cam}`);
      return { name, provider: "brownrice", imageUrl: url, takenAt: null, watchUrl: brownriceWatchUrl(source.cam) };
    }
    case "snowcom": {
      const url = snowcomStillUrl(source.file);
      const image = await imageAt(url);
      if (!image) throw new UpstreamError(url, 404, `cache.snow.com has no ${source.file}`);
      return { name, provider: "snowcom", imageUrl: url, takenAt: parseHttpDate(image.headers.get("last-modified")), watchUrl: null };
    }
  }
}

/** Every cam's newest image. A cam that fails is left out and named in `errors`; all failing is an error. */
export async function fetchWebcams(feed: WebcamFeed): Promise<ResortWebcams> {
  const results = await Promise.allSettled(feed.cams.map((cam) => readWebcam(cam, feed.timeZone)));
  const cams = results.flatMap((r) => (r.status === "fulfilled" ? [r.value] : []));
  const errors = results.flatMap((r, i) =>
    r.status === "rejected" ? [`${feed.cams[i].name}: ${(r.reason as Error).message}`] : [],
  );
  if (cams.length === 0 && results[0]?.status === "rejected") throw results[0].reason;
  return { resortId: feed.resortId, name: feed.name, cams, errors };
}
