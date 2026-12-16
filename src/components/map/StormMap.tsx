"use client";

import { AttributionControl, getVersion, Map as GLMap, NavigationControl, setWorkerUrl } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { alertContains, byPriority } from "@/lib/alerts";
import { readMapCamera, saveMapCamera, useFilters, useSavedLocations } from "@/lib/client-store";
import { selectedOutlook } from "@/lib/filters";
import { forecastProduct } from "@/lib/forecast";
import { buildStyle, keepOverlays, type StyleOptions } from "@/lib/map-style";
import {
  PRECIP_TYPE_ATTRIBUTION,
  PRECIP_TYPE_ATTRIBUTION_HTML,
  PRECIP_TYPE_MAX_NATIVE_ZOOM,
  precipTypeFrame,
} from "@/lib/precip-type";
import type { LatLng, RadarFrame, SavedLocation, StormAlert, StormReport, TropicalStorm, WildfireIncident } from "@/lib/types";
import { AlertDetail, FireDetail, ReportDetail, TropicalDetail } from "../Details";
import { FiltersPanel } from "../FiltersPanel";
import { NearbyBanner } from "../NearbyBanner";
import { useLocation } from "../providers/LocationProvider";
import { useStormData } from "../providers/StormDataProvider";
import { useFilteredData } from "../providers/useFilteredData";
import { useTheme } from "../providers/useTheme";
import { BorderLayer } from "./borders";
import { FireLayer, HotspotLayer, PerimeterLayer, SmokeLayer } from "./fires";
import { ForecastLegend } from "./ForecastLegend";
import { AirQualityLayer } from "./air";
import { AirQualityLegend } from "./AirQualityLegend";
import { RoadLayer } from "./roads";
import { RoadsLegend } from "./RoadsLegend";
import { PlowLayer, RoadWeatherLayer } from "./roadWeather";
import { RoadWeatherLegend } from "./RoadWeatherLegend";
import { SnowpackLayer } from "./snowpack";
import { SnowpackLegend } from "./SnowpackLegend";
import { SavedPlaceSheet, SavedPlacesLayer } from "./places";
import { GLProvider, useGL } from "./gl";
import { provideIcons } from "./icons";
import { AlertLayer, AlertPickPopup, DamageLayer, OutlookLayer, ReportLayer, UserLocationMarker } from "./layers";
import { MapLoadingIndicator, type Busy } from "./LoadingIndicator";
import { OutlookLegend } from "./OutlookLegend";
import { PrecipTypeLegend } from "./PrecipTypeLegend";
import { FrameLayer, FrameTimeline, useFramePlayback } from "./radar";
import { TropicalAreas, TropicalTracks } from "./tropical";
import { WildfireLegend } from "./WildfireLegend";

/**
 * The map: one MapLibre GL map, its basemap and every storm layer.
 *
 * Layer order lives in `map-style.ts` (its slots); each layer component adds
 * itself to its slot. Zoom levels count 512-pixel tiles, so they run one
 * less than most web maps' for the same scale.
 */

// MapLibre's tile worker isn't in the bundle; this server hands it out (see `/map-worker`).
setWorkerUrl(`/map-worker?v=${getVersion()}`);

const NO_FRAMES: RadarFrame[] = [];
/** The ECMWF daily totals step a day at a time: slower than an hourly loop, so each day can be read. */
const DAILY_STEP_MS = 900;

/** Where the map opens when the viewer's location isn't known: New York City. */
const DEFAULT_CENTER: LatLng = [40.7128, -74.006];

/**
 * The opening scale: about 100 miles across a 2560-pixel-wide (1440p) screen,
 * so narrower windows show proportionally less at the same scale.
 */
const OPEN_SPAN_METERS = 100 * 1609.344;
const OPEN_SPAN_PIXELS = 2560;

/** The zoom at which `OPEN_SPAN_METERS` fills `OPEN_SPAN_PIXELS` at latitude `lat` (512-px tiles). */
function openingZoom(lat: number): number {
  const metersPerPixel = OPEN_SPAN_METERS / OPEN_SPAN_PIXELS;
  const equator = 40_075_016.686;
  return Math.log2((equator * Math.cos((lat * Math.PI) / 180)) / (512 * metersPerPixel));
}

/** Tilted past this, the map raises its terrain. */
const TERRAIN_PITCH = 5;

export default function StormMap({ active }: { active: boolean }) {
  const { alerts, allAlerts, reports, damageAreas, filters } = useFilteredData("map");
  const {
    outlook,
    radar,
    tropical,
    forecast,
    fires,
    hotspots,
    smoke,
    air,
    roads,
    roadWeather,
    plows,
    snowpack,
    alerts: alertFeed,
    reports: reportFeed,
  } = useStormData();
  const location = useLocation();
  const { locations: savedPlaces } = useSavedLocations();
  const theme = useTheme();

  const [showFilters, setShowFilters] = useState(false);
  const [selectedAlert, setSelectedAlert] = useState<StormAlert | null>(null);
  const [selectedReport, setSelectedReport] = useState<StormReport | null>(null);
  const [selectedStorm, setSelectedStorm] = useState<TropicalStorm | null>(null);
  const [selectedFire, setSelectedFire] = useState<WildfireIncident | null>(null);
  const [openPlaceId, setOpenPlaceId] = useState<string | null>(null);
  const [pick, setPick] = useState<{ at: LatLng; alerts: StormAlert[]; n: number } | null>(null);
  const [recenter, setRecenter] = useState<{ to: LatLng; zoom: number; n: number } | null>(null);

  // Radar and a forecast animation share one imagery slot; filters never turn both on.
  const manifest = filters.showRadar ? (radar.data?.manifest ?? null) : null;
  // Keyed by the frame times, so a poll that brings nothing new doesn't restart the loop.
  const radarKey = manifest?.frames.map((f) => f.time).join() ?? "";
  const radarFrames = useMemo(
    () => (radarKey ? radarKey.split(",").map((t) => precipTypeFrame(Number(t))) : NO_FRAMES),
    [radarKey],
  );
  const forecastData = filters.forecastProduct && forecast.data?.product === filters.forecastProduct ? forecast.data : null;
  // Keyed the same way: a product this server is still fetching (ECMWF) is
  // polled every few seconds, and each poll would otherwise start loading over.
  const forecastKey = JSON.stringify(forecastData?.frames ?? []);
  const forecastFrames = useMemo(
    () => (forecastKey === "[]" ? NO_FRAMES : (JSON.parse(forecastKey) as RadarFrame[])),
    [forecastKey],
  );
  const imageryOn = radarFrames.length > 0 || forecastData !== null;
  const radarPlayback = useFramePlayback(radarFrames, "newest-first");
  const forecastInfo = forecastData ? forecastProduct(forecastData.product) : null;
  // ECMWF tiles are drawn here, so they load like radar's; the rest come from IEM's and NWS's servers.
  const forecastPlayback = useFramePlayback(forecastFrames, "oldest-first", {
    rateLimited: !forecastInfo?.ecmwf,
    stepMs: forecastInfo?.ecmwf === "total" ? DAILY_STEP_MS : undefined,
  });
  const outlookData = outlook.data;
  const outlookProduct = selectedOutlook(filters);
  const { update: updateFilters } = useFilters("map");
  const selectOutlookDay = useCallback((day: number) => updateFilters({ outlookDay: day }), [updateFilters]);
  const tropicalData = filters.showTropical ? tropical.data : null;
  const fireData = filters.showFires ? fires.data : null;
  const hotspotData = filters.showHotspots ? (hotspots.data?.hotspots ?? null) : null;
  // Hotspot ages are measured from the poll that brought them, so a redraw never recolors them.
  const hotspotsAt = hotspots.updatedAt ?? 0;
  const smokeData = filters.showSmoke ? smoke.data : null;
  const airData = filters.showAirQuality ? air.data : null;
  const roadData = filters.showRoads ? roads.data : null;
  const stationData = filters.showRoadWeather ? roadWeather.data : null;
  const plowData = filters.showPlows ? plows.data : null;
  const snowpackData = filters.showSnowpack ? snowpack.data : null;
  const openPlace = openPlaceId === null ? null : (savedPlaces.find((p) => p.id === openPlaceId) ?? null);
  const openSavedPlace = useCallback((p: SavedLocation) => setOpenPlaceId(p.id), []);
  const showWildfireLegend = filters.showFires || filters.showHotspots || filters.showSmoke;

  // Every alert under a tap, most important first — the polygons stack.
  const pickAt = useCallback(
    (at: LatLng) => {
      const here = alerts.filter((a) => alertContains(a, at)).sort(byPriority);
      if (here.length > 0) setPick((p) => ({ at, alerts: here, n: (p?.n ?? 0) + 1 }));
    },
    [alerts],
  );
  const closePick = useCallback(() => setPick(null), []);

  const flyTo = useCallback((to: LatLng, zoom: number) => setRecenter((r) => ({ to, zoom, n: (r?.n ?? 0) + 1 })), []);

  // Everything the corner spinner waits on; a feed that's switched off never counts as loading.
  const busy: Busy[] = (
    [
      ["alerts", alertFeed],
      ["reports", reportFeed],
      ["outlook", outlook],
      ["radar", radar],
      ["tropical", tropical],
      ["forecast", forecast],
      ["wildfires", fires],
      ["hotspots", hotspots],
      ["smoke", smoke],
      ["air quality", air],
      ["roads", roads],
      ["road weather", roadWeather],
      ["snowplows", plows],
      ["snowpack", snowpack],
    ] as const
  )
    // A failed feed shows in the error pill instead, while it retries.
    .filter(([, feed]) => feed.loading && !feed.error)
    .map(([name, feed]) => ({ name, first: feed.data === null }));
  const errors = [
    alertFeed.error && "alerts",
    reportFeed.error && "reports",
    outlook.error && "outlook",
    radar.error && "radar",
    tropical.error && "tropical",
    forecast.error && "forecast",
    fires.error && "wildfires",
    hotspots.error && "hotspots",
    smoke.error && "smoke",
    air.error && "air quality",
    roads.error && "roads",
    roadWeather.error && "road weather",
    plows.error && "snowplows",
    snowpack.error && "snowpack",
  ].filter(Boolean);

  const locate = async () => {
    const fix = await location.request();
    if (fix) flyTo(fix, 8);
  };

  // Tilted past the terrain threshold when it was left that way.
  const [pitched, setPitched] = useState(() => (readMapCamera()?.pitch ?? 0) > TERRAIN_PITCH);
  const style: StyleOptions = { theme, muted: imageryOn, terrain: pitched };
  const { container, gl } = useGLMap(style, setPitched);

  return (
    <div className="relative h-full w-full">
      <div ref={container} className="h-full w-full" />
      {gl && (
        <GLProvider map={gl}>
          {radarFrames.length > 0 && (
            <FrameLayer
              playback={radarPlayback}
              opacity={filters.radarOpacity}
              maxNativeZoom={PRECIP_TYPE_MAX_NATIVE_ZOOM}
              attribution={PRECIP_TYPE_ATTRIBUTION_HTML}
            />
          )}
          {forecastData && (
            <FrameLayer
              playback={forecastPlayback}
              opacity={filters.radarOpacity}
              // Totals only grow: each day draws over the last instead of crossfading through a dimmer map.
              fade={forecastInfo?.ecmwf === "total" ? "over" : "cross"}
              maxNativeZoom={forecastProduct(forecastData.product).maxNativeZoom}
              attribution={forecastData.attribution}
            />
          )}
          {outlookData && <OutlookLayer data={outlookData} theme={theme} />}
          {smokeData && <SmokeLayer plumes={smokeData.plumes} />}
          <DamageLayer areas={damageAreas} />
          {tropicalData && <TropicalAreas data={tropicalData} theme={theme} />}
          <AlertLayer alerts={alerts} onPick={pickAt} />
          {roadData?.enabled && <RoadLayer segments={roadData.segments} issues={roadData.issues} />}
          {stationData?.enabled && <RoadWeatherLayer stations={stationData.stations} />}
          {plowData?.enabled && <PlowLayer plows={plowData.plows} />}
          {snowpackData && <SnowpackLayer stations={snowpackData.stations} />}
          {fireData && (
            <PerimeterLayer perimeters={fireData.perimeters} incidents={fireData.incidents} onSelect={setSelectedFire} />
          )}
          <BorderLayer theme={theme} />
          {tropicalData && <TropicalTracks data={tropicalData} theme={theme} onSelect={setSelectedStorm} />}
          {airData && <AirQualityLayer sites={airData.sites} />}
          {hotspotData && <HotspotLayer hotspots={hotspotData} now={hotspotsAt} />}
          {fireData && <FireLayer incidents={fireData.incidents} onSelect={setSelectedFire} />}
          <ReportLayer reports={reports} onSelect={setSelectedReport} />
          {filters.showSavedPlaces && savedPlaces.length > 0 && (
            <SavedPlacesLayer places={savedPlaces} theme={theme} onOpen={openSavedPlace} />
          )}
          {location.coord && <UserLocationMarker at={location.coord} accuracy={location.accuracy} />}
          {pick && (
            <AlertPickPopup
              key={pick.n}
              at={pick.at}
              alerts={pick.alerts}
              onSelect={setSelectedAlert}
              onClose={closePick}
            />
          )}
          <MapLoadingIndicator busy={busy} />
          <FitOnShow active={active} home={location.coord} />
          {recenter && <Recenter key={recenter.n} to={recenter.to} zoom={recenter.zoom} />}
        </GLProvider>
      )}

      {/* Top: nearby banner; controls on the right. */}
      <div className="pointer-events-none absolute inset-x-3 top-3 z-[500] flex items-start gap-3">
        <div className="pointer-events-auto flex min-w-0 max-w-md flex-1 flex-col gap-2">
          <NearbyBanner
            onSelectAlert={(id) => setSelectedAlert(alerts.find((a) => a.id === id) ?? alertFeed.data?.alerts.find((a) => a.id === id) ?? null)}
          />
          {errors.length > 0 && (
            <p className="w-fit rounded-full border border-danger/40 bg-ink/85 px-3 py-1 text-xs text-text backdrop-blur-md">
              Couldn&apos;t refresh {errors.join(", ")} — retrying.
            </p>
          )}
        </div>
        <div className="pointer-events-auto ml-auto flex flex-col gap-2">
          <MapButton label="Filters" onClick={() => setShowFilters(true)}>
            <path d="M4 6h16M7 12h10M10 18h4" strokeLinecap="round" />
          </MapButton>
          <MapButton
            label={location.available ? "My location" : "My location needs the HTTPS address"}
            onClick={() => void locate()}
            disabled={!location.available || location.busy}
          >
            <circle cx="12" cy="12" r="3.5" />
            <path d="M12 2v3M12 19v3M2 12h3M19 12h3" strokeLinecap="round" />
          </MapButton>
        </div>
      </div>

      {/* Bottom: legend and radar timeline. */}
      <div className="pointer-events-none absolute inset-x-3 bottom-3 z-[500] flex flex-col items-start gap-2 pr-12">
        {showWildfireLegend && (
          <div className="pointer-events-auto">
            <WildfireLegend
              fires={filters.showFires}
              hotspots={filters.showHotspots}
              smokeDate={filters.showSmoke ? (smokeData?.date ?? "") : null}
            />
          </div>
        )}
        {filters.showAirQuality && (
          <div className="pointer-events-auto">
            <AirQualityLegend hour={airData?.hour ?? null} />
          </div>
        )}
        {filters.showRoads && (
          <div className="pointer-events-auto">
            <RoadsLegend data={roadData} />
          </div>
        )}
        {(filters.showRoadWeather || filters.showPlows) && (
          <div className="pointer-events-auto">
            <RoadWeatherLegend
              stations={filters.showRoadWeather}
              plows={filters.showPlows}
              off={stationData?.enabled === false || plowData?.enabled === false}
              plowCount={plowData?.enabled ? plowData.plows.length : null}
            />
          </div>
        )}
        {filters.showSnowpack && (
          <div className="pointer-events-auto">
            <SnowpackLegend data={snowpackData} />
          </div>
        )}
        {outlookProduct && (
          <div className="pointer-events-auto">
            <OutlookLegend product={outlookProduct} data={outlookData} theme={theme} onSelectDay={selectOutlookDay} />
          </div>
        )}
        {radarFrames.length > 0 && (
          <div className="pointer-events-auto flex w-full max-w-md flex-col gap-2">
            <PrecipTypeLegend />
            <FrameTimeline playback={radarPlayback} label="radar" attribution={PRECIP_TYPE_ATTRIBUTION} />
          </div>
        )}
        {filters.forecastProduct && (
          <div className="pointer-events-auto flex w-full max-w-md flex-col gap-2">
            <ForecastLegend id={filters.forecastProduct} data={forecastData} />
            {forecastData && forecastFrames.length > 0 ? (
              <FrameTimeline
                playback={forecastPlayback}
                label="forecast"
                attribution={forecastProduct(forecastData.product).source}
                withDay={forecastData.product !== "hrrr-refd"}
              />
            ) : (
              forecast.loading && (
                <p className="w-fit rounded-full border border-line bg-ink/85 px-3 py-1 text-xs text-muted backdrop-blur-md">
                  Loading forecast…
                </p>
              )
            )}
          </div>
        )}
      </div>

      {showFilters && <FiltersPanel onClose={() => setShowFilters(false)} />}
      {selectedAlert && <AlertDetail alert={selectedAlert} onClose={() => setSelectedAlert(null)} />}
      {selectedReport && <ReportDetail report={selectedReport} onClose={() => setSelectedReport(null)} />}
      {selectedFire && (
        <FireDetail
          // Show the latest numbers even if the sheet was opened from an older poll.
          fire={fireData?.incidents.find((f) => f.id === selectedFire.id) ?? selectedFire}
          perimeter={fireData?.perimeters.find((p) => p.id === selectedFire.id) ?? null}
          onClose={() => setSelectedFire(null)}
        />
      )}
      {openPlace && (
        <SavedPlaceSheet
          key={openPlace.id}
          place={openPlace}
          alerts={allAlerts}
          reports={reports}
          onClose={() => setOpenPlaceId(null)}
        />
      )}
      {selectedStorm && (
        <TropicalDetail
          // Show the latest advisory's numbers even if the sheet was opened from an older poll.
          storm={tropicalData?.storms.find((s) => s.id === selectedStorm.id) ?? selectedStorm}
          onClose={() => setSelectedStorm(null)}
        />
      )}
    </div>
  );
}

function MapButton({
  label,
  onClick,
  disabled,
  children,
}: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      onClick={onClick}
      disabled={disabled}
      className="flex h-10 w-10 items-center justify-center rounded-full border border-line bg-ink/85 text-text shadow-lg backdrop-blur-md transition-colors hover:border-muted-dim disabled:opacity-40"
    >
      <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.8">
        {children}
      </svg>
    </button>
  );
}

/**
 * The map itself, created once, and its style kept in step with `options`:
 * a new theme, fading or tilt restyles it in place, overlays and all.
 * `gl` is null until the first style has loaded.
 */
function useGLMap(options: StyleOptions, onPitched: (pitched: boolean) => void) {
  const container = useRef<HTMLDivElement>(null);
  const [gl, setGl] = useState<GLMap | null>(null);
  const latest = useRef(options);
  useEffect(() => {
    latest.current = options;
  });

  useEffect(() => {
    const left = readMapCamera();
    const map = new GLMap({
      container: container.current!,
      style: buildStyle(latest.current),
      center: left ? [left.lon, left.lat] : [DEFAULT_CENTER[1], DEFAULT_CENTER[0]],
      zoom: left ? left.zoom : openingZoom(DEFAULT_CENTER[0]),
      bearing: left?.bearing ?? 0,
      pitch: left?.pitch ?? 0,
      minZoom: 2,
      maxZoom: 18,
      maxPitch: 70,
      attributionControl: false,
    });
    map.addControl(new NavigationControl({ visualizePitch: true }), "bottom-right");
    map.addControl(new AttributionControl({ compact: true }), "bottom-right");
    // Compact attribution starts open on a wide map, over the storm layers; start it folded.
    map.once("load", () =>
      map.getContainer().querySelector(".maplibregl-ctrl-attrib")?.classList.remove("maplibregl-compact-show"),
    );
    const stopIcons = provideIcons(map);
    map.on("pitchend", () => onPitched(map.getPitch() > TERRAIN_PITCH));
    map.once("load", () => setGl(map));
    return () => {
      stopIcons();
      map.remove();
      setGl(null);
    };
  }, [onPitched]);

  const { theme, muted, terrain } = options;
  useEffect(() => {
    gl?.setStyle(buildStyle({ theme, muted, terrain }), { transformStyle: keepOverlays });
  }, [gl, theme, muted, terrain]);

  return { container, gl };
}

/**
 * The map sits in a container that may be hidden when it mounts (the first
 * page opened wasn't the map), so MapLibre can settle on a zero size.
 * Re-measure whenever it's shown, and the first time it has real dimensions
 * open on the viewer's location (New York City if it isn't known yet).
 * A location that turns up later still moves the map there, as long as the
 * viewer hasn't panned or zoomed it themselves.
 *
 * Once the map is somewhere the viewer chose (moved it, or it found them), it
 * remembers where it was left and opens there next time instead. The
 * placeholder opening view isn't remembered, so it can't stick.
 */
function FitOnShow({ active, home }: { active: boolean; home: LatLng | null }) {
  const { map } = useGL();
  const [left] = useState(readMapCamera);
  const framed = useRef(false);
  const homed = useRef(left !== null);
  const touched = useRef(false);

  useEffect(() => {
    const onMove = (e: { originalEvent?: unknown }) => {
      if (e.originalEvent) touched.current = true;
    };
    const onMoveEnd = () => {
      if (!touched.current && !homed.current) return;
      const center = map.getCenter();
      saveMapCamera({
        lat: center.lat,
        lon: center.lng,
        zoom: map.getZoom(),
        bearing: map.getBearing(),
        pitch: map.getPitch(),
      });
    };
    map.on("movestart", onMove);
    map.on("moveend", onMoveEnd);
    return () => {
      map.off("movestart", onMove);
      map.off("moveend", onMoveEnd);
    };
  }, [map]);

  useEffect(() => {
    if (!active) return;
    const id = window.setTimeout(() => {
      map.resize();
      if (map.getContainer().clientHeight === 0) return;
      if (!framed.current) {
        if (left) {
          map.jumpTo({ center: [left.lon, left.lat], zoom: left.zoom, bearing: left.bearing, pitch: left.pitch });
        } else {
          const at = home ?? DEFAULT_CENTER;
          map.jumpTo({ center: [at[1], at[0]], zoom: openingZoom(at[0]) });
          homed.current = home !== null;
        }
        framed.current = true;
      } else if (home && !homed.current && !touched.current) {
        map.flyTo({ center: [home[1], home[0]], zoom: openingZoom(home[0]), duration: 800 });
        homed.current = true;
      }
    }, 0);
    return () => window.clearTimeout(id);
  }, [active, map, home, left]);
  return null;
}

/** Fly to a point, zooming in to at least `zoom` (never out). */
function Recenter({ to, zoom }: { to: LatLng; zoom: number }) {
  const { map } = useGL();
  useEffect(() => {
    map.flyTo({ center: [to[1], to[0]], zoom: Math.max(map.getZoom(), zoom), duration: 800 });
  }, [map, to, zoom]);
  return null;
}
