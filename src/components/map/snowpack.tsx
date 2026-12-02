"use client";

import { memo, useMemo, useState } from "react";
import { collection, point } from "@/lib/map-features";
import { bandStyle, snowpackBand, type SnowpackStation } from "@/lib/snowpack";
import { MapPopup, useOverlay, useOverlayClick, type OverlayLayer } from "./gl";
import { snowpackIcon } from "./icons";

/**
 * SNOTEL snowpack: a snowflake per station in NRCS's colors, with its
 * water's share of median at its heart. About 900 stations, so they
 * collide at a West-wide zoom and fill in closer; the high-country stations
 * keep their place.
 */

const SNOWPACK_LAYERS: OverlayLayer[] = [
  {
    id: "flakes",
    type: "symbol",
    layout: {
      "icon-image": ["get", "icon"],
      "icon-size": ["interpolate", ["linear"], ["zoom"], 4, 0.7, 7, 1],
      "icon-allow-overlap": false,
      "icon-padding": 1,
      "symbol-sort-key": ["get", "order"],
    },
  },
];

/**
 * Lowest first. In a crowded spot the station with the deepest usual
 * snowpack wins: the high sites carry the water, while low ones with a
 * couple of inches swing to 0% or 400% on one storm. Stations without a
 * median go last.
 */
const order = (s: SnowpackStation) => (s.pctMedian === null ? 10_000 : -(s.medianPeakIn ?? 0));

const inches = (n: number | null) => (n === null ? null : `${n.toFixed(1)}″`);

export const SnowpackLayer = memo(function SnowpackLayer({ stations }: { stations: SnowpackStation[] }) {
  const features = useMemo(
    () =>
      collection(
        stations.map((s, i) =>
          point([s.lat, s.lon], { i, icon: snowpackIcon(snowpackBand(s.pctMedian), s.pctMedian, s.sweIn), order: order(s) }),
        ),
      ),
    [stations],
  );
  useOverlay("snowpack", "snowpack", features, SNOWPACK_LAYERS);

  const [picked, setPicked] = useState<SnowpackStation | null>(null);
  useOverlayClick("snowpack", ["flakes"], (feature) => setPicked(stations[Number(feature.properties.i)] ?? null));
  if (!picked) return null;
  const shown = picked;
  const band = bandStyle(snowpackBand(shown.pctMedian));
  const rows: [string, string | null][] = [
    ["Water", inches(shown.sweIn)],
    ["Median today", inches(shown.medianIn)],
    [
      "Usual peak",
      shown.medianPeakIn === null
        ? null
        : `${inches(shown.medianPeakIn)}${shown.medianPeakIn > 0 ? ` (${Math.round((shown.sweIn / shown.medianPeakIn) * 100)}% there)` : ""}`,
    ],
    ["Elevation", `${shown.elevationFt.toLocaleString()} ft`],
  ];
  return (
    <MapPopup at={[shown.lat, shown.lon]} offset={12} onClose={() => setPicked((p) => (p === shown ? null : p))}>
      <strong className="block">{shown.name}</strong>
      <span className="mt-1 flex items-center gap-2">
        <span className="rounded px-1.5 py-0.5 text-xs font-bold tabular-nums" style={{ background: band.color, color: band.text }}>
          {shown.pctMedian === null ? "—" : `${shown.pctMedian}%`}
        </span>
        <span className="text-muted">{shown.pctMedian === null ? band.label : "of median"}</span>
      </span>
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
      <span className="mt-1 block text-muted-dim">NRCS SNOTEL · {shown.date}</span>
    </MapPopup>
  );
});
