"use client";

import { memo, useMemo, useState } from "react";
import { formatAgo, formatDateTime } from "@/lib/format";
import { collection, point } from "@/lib/map-features";
import { compass, type RoadWeatherStation, type Snowplow } from "@/lib/road-weather";
import { useNow } from "../providers/useNow";
import { MapPopup, useOverlay, useOverlayClick, type OverlayLayer } from "./gl";
import { PLOW_DOT_ICON, PLOW_ICON, stationIcon } from "./icons";

/**
 * Ground truth from CDOT: road weather stations (air temperature on a pill
 * colored by the pavement) and the snowplows out working (an arrow turned to
 * the way each is headed). One layer and one popup each.
 */

/**
 * Placement priority, lowest first: where stations crowd (the I-70 corridor,
 * Denver), pavement that could bite keeps its pill and dry pavement gives way.
 */
const SURFACE_PRIORITY = { ice: 0, snow: 1, wet: 2, dry: 3, unknown: 4 } as const;

const STATION_LAYERS: OverlayLayer[] = [
  {
    id: "pills",
    type: "symbol",
    layout: {
      "icon-image": ["get", "icon"],
      "icon-size": ["interpolate", ["linear"], ["zoom"], 5, 0.75, 8, 1],
      // Crowded pills collide and the lesser ones wait for a closer zoom.
      "icon-allow-overlap": false,
      "icon-padding": 1,
      "symbol-sort-key": ["get", "order"],
    },
  },
];

const PLOW_LAYERS: OverlayLayer[] = [
  {
    id: "arrows",
    type: "symbol",
    layout: {
      "icon-image": ["get", "icon"],
      "icon-rotate": ["get", "bearing"],
      // Turned against the map, so north-up or rotated, an arrow points down the road.
      "icon-rotation-alignment": "map",
      "icon-size": ["interpolate", ["linear"], ["zoom"], 5, 0.7, 9, 1],
      "icon-allow-overlap": true,
      "icon-ignore-placement": true,
    },
  },
];

const deg = (f: number | null) => (f === null ? "—" : `${f}°F`);

export const RoadWeatherLayer = memo(function RoadWeatherLayer({ stations }: { stations: RoadWeatherStation[] }) {
  const features = useMemo(
    () =>
      collection(
        stations.map((s, i) =>
          point(s.at, { i, icon: stationIcon(s.surfaceKind, s.airF, s.surfaceF), order: SURFACE_PRIORITY[s.surfaceKind] }),
        ),
      ),
    [stations],
  );
  useOverlay("roadWeather", "roadWeather", features, STATION_LAYERS);

  const [picked, setPicked] = useState<RoadWeatherStation | null>(null);
  useOverlayClick("roadWeather", ["pills"], (feature) => setPicked(stations[Number(feature.properties.i)] ?? null));
  if (!picked) return null;
  const shown = picked;
  const wind =
    shown.windMph === null
      ? null
      : `${shown.windFrom ? `${shown.windFrom} ` : ""}${shown.windMph} mph${shown.gustMph !== null && shown.gustMph > shown.windMph ? `, gusts ${shown.gustMph}` : ""}`;
  const rows: [string, string | null][] = [
    ["Air", deg(shown.airF)],
    ["Pavement", shown.surfaceF === null ? null : deg(shown.surfaceF)],
    ["Surface", shown.surface],
    ["Grip", shown.friction === null ? null : `${Math.round(shown.friction * 100)}%`],
    ["Wind", wind],
    ["Humidity", shown.humidity === null ? null : `${shown.humidity}%`],
    ["Falling", shown.precipitation],
  ];
  return (
    <MapPopup at={shown.at} offset={12} onClose={() => setPicked((p) => (p === shown ? null : p))}>
      <strong className="block">{shown.name}</strong>
      <dl className="mt-1 grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5">
        {rows
          .filter((r): r is [string, string] => r[1] !== null)
          .map(([k, v]) => (
            <div key={k} className="contents">
              <dt className="text-muted-dim">{k}</dt>
              <dd className="tabular-nums">{v}</dd>
            </div>
          ))}
      </dl>
      <span className="mt-1 block text-muted-dim">CDOT road weather station · {formatDateTime(shown.updated)}</span>
    </MapPopup>
  );
});

export const PlowLayer = memo(function PlowLayer({ plows }: { plows: Snowplow[] }) {
  const features = useMemo(
    () =>
      collection(
        plows.map((p, i) => point(p.at, { i, icon: p.bearing === null ? PLOW_DOT_ICON : PLOW_ICON, bearing: p.bearing ?? 0 })),
      ),
    [plows],
  );
  useOverlay("plows", "plows", features, PLOW_LAYERS);

  const [picked, setPicked] = useState<Snowplow | null>(null);
  useOverlayClick("plows", ["arrows"], (feature) => setPicked(plows[Number(feature.properties.i)] ?? null));
  if (!picked) return null;
  return <PlowPopup plow={picked} onClose={() => setPicked((p) => (p === picked ? null : p))} />;
});

function PlowPopup({ plow, onClose }: { plow: Snowplow; onClose: () => void }) {
  const now = useNow();
  const heading = plow.bearing === null ? null : `heading ${compass(plow.bearing)}`;
  const speed = plow.mph === null ? null : `about ${plow.mph} mph`;
  return (
    <MapPopup at={plow.at} offset={12} onClose={onClose}>
      <strong className="block">CDOT snowplow</strong>
      <span className="block text-muted">{[heading, speed].filter(Boolean).join(", ") || "Out working"}</span>
      <span className="block text-muted-dim">GPS {formatAgo(plow.reportedAt, now)}</span>
    </MapPopup>
  );
}
