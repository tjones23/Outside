/**
 * Hit every upstream once and report pass/fail with timings.
 *
 * The first thing to run when the map looks wrong: it separates "an upstream
 * is down or changed shape" from "the app is broken" in one screen. Uses the
 * same fetchers and parsers as the app, without Next's cache in front.
 *
 *   npm run check:sources
 */
import { gunzipSync } from "node:zlib";
import {
  cotripKey,
  fetchCotripFeed,
  fetchPlows,
  fetchRoadWeather,
  fetchRoads,
  fetchAirQuality,
  fetchAlertFeed,
  fetchAlerts,
  fetchFireIncidents,
  fetchFirePerimeters,
  fetchForecast,
  fetchNdfdTile,
  fetchNdfdTimes,
  fetchGeocode,
  fetchHotspots,
  fetchMrmsFile,
  fetchOutlook,
  fetchPointForecast,
  fetchSnowBlend,
  fetchSnowPast,
  fetchSnotelDepths,
  fetchSnowpack,
  fetchSnotelStations,
  fetchReportDay,
  fetchResortConditions,
  fetchSmoke,
  fetchTropical,
  fetchWindFile,
  fetchWindRunPublished,
  fetchWwaOutlines,
  userAgent,
} from "../src/lib/sources/upstream";
import { forecastProduct, pickNdfdTimes } from "../src/lib/forecast";
import { outlookProduct } from "../src/lib/outlook";
import { HOTSPOT_MAX_HOURS } from "../src/lib/wildfire";
import { parseDestinations, parseRoadConditions, RESORT_ACCESS } from "../src/lib/roads";
import { convectiveDate } from "../src/lib/reports";
import { CONDITIONS_SITES, terrainCounts } from "../src/lib/resort-conditions";
import { parseGrib2, recentFrameTimes, type MrmsProduct } from "../src/lib/mrms";
import { framesToDraw, parseWindGrib, recentRuns, WIND_MODELS } from "../src/lib/wind";

try {
  process.loadEnvFile(".env.local");
} catch {
  // No .env.local is fine — nothing in it is required.
}

let failures = 0;

async function check(name: string, run: () => Promise<string>): Promise<void> {
  const started = performance.now();
  try {
    const detail = await run();
    const ms = Math.round(performance.now() - started);
    console.log(`  \x1b[32m✓\x1b[0m ${name.padEnd(28)} ${String(ms).padStart(5)} ms  ${detail}`);
  } catch (error) {
    failures++;
    const ms = Math.round(performance.now() - started);
    console.log(`  \x1b[31m✗\x1b[0m ${name.padEnd(28)} ${String(ms).padStart(5)} ms  ${(error as Error).message}`);
  }
}

async function tileStatus(url: string, z: number): Promise<number> {
  // A tile over Oklahoma at zoom z.
  const x = Math.floor(((-97.5 + 180) / 360) * 2 ** z);
  const lat = (35.5 * Math.PI) / 180;
  const y = Math.floor(((1 - Math.log(Math.tan(lat) + 1 / Math.cos(lat)) / Math.PI) / 2) * 2 ** z);
  const response = await fetch(url.replace("{z}", String(z)).replace("{x}", String(x)).replace("{y}", String(y)));
  return response.status;
}

async function main(): Promise<void> {
  console.log(`User-Agent: ${userAgent()}\n`);
  const now = new Date();

  await check("NWS active alerts", async () => {
    const { alerts } = await fetchAlertFeed();
    const warnings = alerts.filter((a) => a.isWarning).length;
    return `${alerts.length} active (${warnings} warnings)`;
  });

  await check("NWS alert outlines (map svc)", async () => {
    const outlines = await fetchWwaOutlines();
    return `${Object.keys(outlines).length} zone-based alerts outlined`;
  });

  await check("NWS alerts, joined", async () => {
    const alerts = await fetchAlerts();
    const drawn = alerts.filter((a) => a.polygons.length > 0).length;
    return `${drawn} of ${alerts.length} have an outline`;
  });

  await check("SPC reports (today.csv)", async () => {
    const reports = await fetchReportDay(convectiveDate(now), true);
    return `${reports.length} reports for ${convectiveDate(now)}`;
  });

  await check("SPC reports (yesterday)", async () => {
    const date = convectiveDate(now, 1);
    const reports = await fetchReportDay(date, false);
    return `${reports.length} reports for ${date}`;
  });

  await check("SPC day 1 categorical", async () => {
    const { features } = await fetchOutlook(outlookProduct(1, "categorical"));
    return features.length ? features.map((f) => f.label).join(" ") : "no risk areas";
  });

  await check("SPC day 1 tornado", async () => {
    const { features } = await fetchOutlook(outlookProduct(1, "tornado"));
    const hatched = features.filter((f) => f.isHatched).length;
    return features.length ? `${features.length} areas, ${hatched} hatched` : "no risk areas";
  });

  await check("WPC excessive rainfall d1", async () => {
    const { features } = await fetchOutlook(outlookProduct(1, "rainfall"));
    return features.length ? features.map((f) => f.label).join(" ") : "no risk areas";
  });

  await check("NHC storms + outlook", async () => {
    const { storms, outlook, disturbances } = await fetchTropical();
    const named = storms.map((s) => `${s.name} (${s.forecast.length} pts, ${s.cone.length ? "cone" : "no cone"})`);
    return `${storms.length} storms${named.length ? `: ${named.join(", ")}` : ""}; ${outlook.length} outlook areas, ${disturbances.length} disturbances`;
  });

  await check("NIFC wildfires (WFIGS)", async () => {
    const fires = await fetchFireIncidents();
    const active = fires.filter((f) => (f.contained ?? 0) < 100).length;
    const big = fires.filter((f) => (f.acres ?? 0) >= 1000).length;
    return `${fires.length} wildfires (${active} not yet contained, ${big} over 1,000 acres)`;
  });

  await check("NIFC fire perimeters (WFIGS)", async () => {
    const perimeters = await fetchFirePerimeters();
    const rings = perimeters.reduce((n, p) => n + p.rings.length, 0);
    return `${perimeters.length} perimeters, ${rings} pieces`;
  });

  await check("VIIRS hotspots (Living Atlas)", async () => {
    const hotspots = await fetchHotspots();
    const recent = hotspots.filter((h) => Date.now() - h.time <= 6 * 3_600_000).length;
    return `${hotspots.length} in the last ${HOTSPOT_MAX_HOURS} h (${recent} in the last 6 h)`;
  });

  await check("NOAA HMS smoke", async () => {
    const { date, plumes } = await fetchSmoke(now);
    const heavy = plumes.filter((p) => p.density === "heavy").length;
    return `${plumes.length} plumes for ${date} (${heavy} heavy)`;
  });

  await check("EPA AirNow hourly AQI", async () => {
    const { hour, sites } = await fetchAirQuality(now);
    const worst = sites.reduce((max, s) => Math.max(max, s.aqi), 0);
    const age = Math.round((Date.now() - Date.parse(hour)) / 60_000);
    return `${sites.length} monitors for ${hour.slice(11, 16)}Z (${age} min ago), worst AQI ${worst}`;
  });

  await check("HRRR future radar (IEM)", async () => {
    const { frames, runTime } = await fetchForecast("hrrr-refd", Date.now());
    const status = await tileStatus(frames[0].url, 6);
    if (status !== 200) throw new Error(`tile HTTP ${status}`);
    return `${frames.length} frames, run ${new Date((runTime ?? 0) * 1000).toISOString().slice(11, 16)}Z, tile 200`;
  });

  await check("NDFD temperature (WMS)", async () => {
    const layer = forecastProduct("ndfd-temp").ndfd!.layer;
    const times = pickNdfdTimes(await fetchNdfdTimes(layer), Date.now());
    // The zoom-6 tile over Oklahoma, as the map's tile route asks for it.
    const tile = await fetchNdfdTile(layer, times[0], 6, 14, 25);
    return `${times.length} frames from ${times[0]}Z, tile ${tile.length} bytes`;
  });

  await check("NWS 7-day forecast (Alta, UT)", async () => {
    const { place, days } = await fetchPointForecast(40.5884, -111.6386, Date.now());
    if (days.length === 0) throw new Error("no forecast periods");
    const snowDays = days.filter((d) => d.snowIn !== null).length;
    return `${place ?? "?"}: ${days.length} days, snow amounts for ${snowDays}`;
  });

  await check("Open-Meteo snow blend (Alta)", async () => {
    const blend = await fetchSnowBlend(40.5884, -111.6386, Date.now(), 9800, [
      { label: "Base", elevationFt: 8530 },
      { label: "Summit", elevationFt: 11068 },
    ]);
    const next5 = blend.periods[0];
    const failed = blend.failed.length > 0 ? `, failed: ${blend.failed.join(", ")}` : "";
    const bands = blend.bands.map((b) => `${b.label.toLowerCase()} ${b.periods[0]?.snowIn ?? "?"}″`).join(", ");
    const v = blend.verification;
    const checked = v
      ? `; checked against ${v.stations.length} gauges, ${v.models.filter((m) => m.wetDays > 0).length} models scored`
      : "; no gauges";
    const t = v?.type;
    const type = t
      ? `; rain/snow from ${t.wetDays} wet days: line ${t.phaseShiftC >= 0 ? "+" : ""}${t.phaseShiftC} °C, matched ${t.matchedBefore}→${t.matchedAfter}, ratio measured ${t.measuredRatio ?? "?"}:1 vs ${t.modelRatio ?? "?"}:1`
      : "; no rain/snow line learned";
    return `${blend.loaded.length}/${blend.loaded.length + blend.failed.length} models, next 5 days ${next5?.snowIn ?? "?"}″ (${bands})${failed}${checked}${type}`;
  });

  await check("Open-Meteo past + SNOTEL (Alta)", async () => {
    const past = await fetchSnowPast(40.5884, -111.6386, Date.now());
    const last5 = past.periods[0];
    const station = past.snotel ? `, ${past.snotel.station.name} ${past.snotel.depthIn ?? "?"}″ deep` : ", no SNOTEL";
    return `${past.loaded.length} models, last 5 days ${last5?.snowIn ?? "?"}″${station}`;
  });

  for (const site of CONDITIONS_SITES) {
    await check(`${site.name} conditions`, async () => {
      const c = await fetchResortConditions(site);
      if (c.errors.length > 0) throw new Error(c.errors.join("; "));
      const n = terrainCounts(c.terrain!);
      const of = (open: number | null, total: number | null) => (total === null ? `${open ?? "?"}` : `${open}/${total}`);
      const runs = n.trailsOpen !== null ? `${of(n.trailsOpen, n.trails)} trails` : `${c.terrain!.openPercent ?? "?"}% of terrain`;
      return `base ${c.snow!.baseIn ?? "?"}″, 24 h ${c.snow!.day1In ?? "?"}″; ${of(n.liftsOpen, n.lifts)} lifts, ${runs} open`;
    });
  }

  await check("SNOTEL latest depths", async () => {
    const stations = await fetchSnotelStations();
    const depths = await fetchSnotelDepths(stations, Date.now());
    return `${depths.length}/${stations.length} stations reporting, ${depths.filter((d) => d.depthIn > 0).length} with snow`;
  });

  await check("SNOTEL snowpack vs. median", async () => {
    const stations = await fetchSnotelStations();
    const { stations: pack, missing } = await fetchSnowpack(stations, Date.now());
    if (missing.length > 0) throw new Error(`${missing.join(", ")} didn't load`);
    const pcts = pack.flatMap((s) => (s.pctMedian === null ? [] : [s.pctMedian])).sort((a, b) => a - b);
    const typical = pcts.length > 0 ? `${pcts[pcts.length >> 1]}%` : "?";
    return `${pack.length}/${stations.length} stations, ${pcts.length} with a median; typical ${typical} of median`;
  });

  for (const product of ["PrecipFlag", "SeamlessHSR"] as MrmsProduct[]) {
    await check(`NOAA MRMS ${product}`, async () => {
      // The newest ten-minute frame NCEP has; the latest is often a minute or two away.
      for (const time of recentFrameTimes(Date.now(), 3)) {
        const file = await fetchMrmsFile(product, time);
        if (!file) continue;
        const { grid } = parseGrib2(gunzipSync(file));
        const age = Math.round((Date.now() / 1000 - time) / 60);
        return `${grid.ni}×${grid.nj} grid, ${age} min old, ${Math.round(file.length / 1024)} KB`;
      }
      throw new Error("none of the last three frames is published");
    });
  }

  for (const model of WIND_MODELS) {
    await check(`NOAA ${model.name} 10 m wind`, async () => {
      // The newest finished run, and the first of its frames the map would draw.
      for (const run of recentRuns(model, Date.now(), 3)) {
        if (!(await fetchWindRunPublished(model.id, run))) continue;
        const { hour } = framesToDraw(model, run, Date.now())[0];
        const file = await fetchWindFile(model.id, run, hour);
        if (!file) throw new Error(`run ${new Date(run * 1000).toISOString().slice(11, 13)}Z has no f${hour}`);
        const { grid } = parseWindGrib(file);
        const age = Math.round((Date.now() / 1000 - run) / 3600);
        return `run ${age} h old, f${hour} ${grid.ni}×${grid.nj} ${grid.kind}, ${Math.round(file.length / 1024)} KB`;
      }
      throw new Error("none of the last three runs is published");
    });
  }

  const cotrip = cotripKey();
  if (!cotrip) {
    console.log(`  - ${"COtrip roads".padEnd(28)}          skipped: no COTRIP_API_KEY`);
  } else {
    await check("COtrip roads", async () => {
      const [conditions, destinations] = await Promise.all([
        fetchCotripFeed("roadConditions", cotrip),
        fetchCotripFeed("destinations", cotrip),
      ]);
      const segments = parseRoadConditions(conditions);
      // The resort drives name travel-time routes by CDOT's exact names; a rename drops them silently.
      const published = new Set(parseDestinations(destinations).map((t) => t.name));
      const gone = [...new Set(Object.values(RESORT_ACCESS).flatMap((a) => a.travel.map((t) => t.name)))].filter((n) => !published.has(n));
      if (gone.length > 0) throw new Error(`travel-time routes no longer published: ${gone.join("; ")}`);
      const roads = await fetchRoads(cotrip, Date.now());
      const notClear = Object.values(roads.resorts).filter((r) => r.level !== "clear").length;
      const missing = roads.missing.length > 0 ? `, missing ${roads.missing.join(", ")}` : "";
      return `${segments.length} stretches, ${Object.keys(roads.resorts).length} resorts, ${notClear} with something on the drive${missing}`;
    });
    await check("COtrip road weather", async () => {
      const stations = await fetchRoadWeather(cotrip, Date.now());
      if (stations.length === 0) throw new Error("no station has reported in the last 3 hours");
      const withAir = stations.filter((s) => s.airF !== null).length;
      return `${stations.length} stations reporting, ${withAir} with air temperature`;
    });
    await check("COtrip snowplows", async () => {
      const plows = await fetchPlows(cotrip, Date.now());
      // None out is a dry day, not a failure; the fetch itself throwing is.
      return `${plows.length} plows out driving`;
    });
  }

  await check("Nominatim search", async () => {
    const results = await fetchGeocode("moore, ok");
    if (results.length === 0) throw new Error("no results for 'moore, ok'");
    return `${results[0].name} → ${results[0].lat.toFixed(3)}, ${results[0].lon.toFixed(3)}`;
  });

  console.log(failures ? `\n${failures} failed.` : "\nAll sources reachable.");
}

main().then(
  () => process.exit(failures ? 1 : 0),
  (error) => {
    console.error(error);
    process.exit(1);
  },
);
