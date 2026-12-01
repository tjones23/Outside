"use client";

import type { ExpressionSpecification } from "maplibre-gl";
import { memo, useMemo, useState } from "react";
import { formatDateTime } from "@/lib/format";
import { collection, line, point } from "@/lib/map-features";
import { routeLabel, type RoadIssue, type RoadLevel, type RoadMapSegment } from "@/lib/roads";
import type { LatLng } from "@/lib/types";
import { MapPopup, useOverlay, useOverlayClick, type OverlayLayer } from "./gl";

/**
 * Colorado's state highways from COtrip: each stretch colored by what plow
 * drivers report or the chain or traction law on it, and a dot for each
 * closure, crash and lane closure. Two overlays — lines under the basemap's
 * labels, dots above them.
 */

/** Line and dot colors by level, worst last. Shared with the legend. */
export const ROAD_COLORS: Record<RoadLevel, string> = {
  clear: "#34c77b",
  caution: "#f5b400",
  traction: "#ff7a1a",
  chains: "#ef4444",
  closed: "#a21caf",
};

export const ROAD_LEVEL_LABEL: Record<RoadLevel, string> = {
  clear: "Dry",
  caution: "Snow, ice or wind",
  traction: "Traction law",
  chains: "Chain law",
  closed: "Closed",
};

/** A clear road is context; anything worse should stand out at a state zoom. */
const LINE_WIDTH: Record<RoadLevel, number> = { clear: 1.6, caution: 3, traction: 3.5, chains: 4, closed: 4 };

/** Widths grow with zoom: thin at the whole state, road-like up close. */
const byZoom = (extra: number): ExpressionSpecification => [
  "interpolate",
  ["linear"],
  ["zoom"],
  5,
  ["+", extra, ["*", 0.6, ["get", "w"]]],
  9,
  ["+", extra, ["get", "w"]],
  13,
  ["+", extra, ["*", 2, ["get", "w"]]],
];

const LINE_LAYERS: OverlayLayer[] = [
  {
    // A dark edge so yellow and green hold up on pale terrain.
    id: "casing",
    type: "line",
    layout: { "line-cap": "round", "line-join": "round", "line-sort-key": ["get", "order"] },
    paint: { "line-color": "#000000", "line-opacity": 0.35, "line-width": byZoom(2) },
  },
  {
    id: "lines",
    type: "line",
    layout: { "line-cap": "round", "line-join": "round", "line-sort-key": ["get", "order"] },
    paint: { "line-color": ["get", "color"], "line-width": byZoom(0) },
  },
];

const RANK: Record<RoadLevel, number> = { clear: 0, caution: 1, traction: 2, chains: 3, closed: 4 };

const DOT_LAYERS: OverlayLayer[] = [
  {
    id: "dots",
    type: "circle",
    paint: {
      "circle-radius": ["interpolate", ["linear"], ["zoom"], 5, ["*", 0.7, ["get", "r"]], 10, ["get", "r"]],
      "circle-color": ["get", "fill"],
      "circle-stroke-color": ["get", "stroke"],
      "circle-stroke-width": 1.5,
    },
  },
];

/** Roadwork dots: there are dozens, and gray keeps them from reading as trouble. */
export const ROADWORK_COLOR = "#9ca3af";

/** What a dot looks like: closures biggest; a closure that hasn't started is hollow. */
function dotStyle(issue: RoadIssue): { fill: string; stroke: string; r: number } {
  const color = issue.kind === "construction" ? ROADWORK_COLOR : ROAD_COLORS[issue.level];
  const r = issue.level === "closed" ? 7 : issue.level === "caution" ? 5 : 6;
  return issue.upcoming ? { fill: "#ffffff", stroke: color, r } : { fill: color, stroke: "#ffffff", r };
}

type Picked = { kind: "segment"; segment: RoadMapSegment; at: LatLng } | { kind: "issue"; issue: RoadIssue };

export const RoadLayer = memo(function RoadLayer({ segments, issues }: { segments: RoadMapSegment[]; issues: RoadIssue[] }) {
  const lines = useMemo(
    () =>
      collection(
        segments.flatMap((s, i) =>
          s.paths.map((path) => line(path, { i, color: ROAD_COLORS[s.level], w: LINE_WIDTH[s.level], order: RANK[s.level] })),
        ),
      ),
    [segments],
  );
  // The server sends the worst last, so it draws on top.
  const dots = useMemo(
    () => collection(issues.flatMap((issue, i) => (issue.at ? [point(issue.at, { i, ...dotStyle(issue) })] : []))),
    [issues],
  );
  useOverlay("roads", "roads", lines, LINE_LAYERS);
  useOverlay("roadIssues", "roadIssues", dots, DOT_LAYERS);

  const [picked, setPicked] = useState<Picked | null>(null);
  useOverlayClick("roads", ["lines", "casing"], (feature, at) => {
    const segment = segments[Number(feature.properties.i)];
    if (segment) setPicked({ kind: "segment", segment, at });
  });
  useOverlayClick("roadIssues", ["dots"], (feature) => {
    const issue = issues[Number(feature.properties.i)];
    if (issue) setPicked({ kind: "issue", issue });
  });

  if (!picked) return null;
  // Tapping another road while a popup is open: the tap picks the new one, then
  // the old popup reports it closed. Only forget the pick if it's still that one.
  const shown = picked;
  const close = () => setPicked((p) => (p === shown ? null : p));
  if (picked.kind === "segment") {
    const s = picked.segment;
    return (
      <MapPopup at={picked.at} onClose={close}>
        <strong className="block">
          {routeLabel(s.route)} · {s.name}
        </strong>
        <span className="mt-1 flex items-center gap-2">
          <span aria-hidden="true" className="h-2 w-4 shrink-0 rounded-sm" style={{ background: ROAD_COLORS[s.level] }} />
          <span className="text-muted">{s.conditions.join(", ") || "No report from the plows"}</span>
        </span>
        {s.laws.map((law) => (
          <span key={law} className="block font-medium">
            {law}
          </span>
        ))}
      </MapPopup>
    );
  }
  const issue = picked.issue;
  return (
    <MapPopup at={issue.at!} offset={10} maxWidth={320} onClose={close}>
      <strong className="block">{issue.title}</strong>
      <span className="block text-muted">
        {[
          issue.where,
          issue.upcoming
            ? `${formatDateTime(issue.startsAt)}${issue.endsAt ? ` – ${formatDateTime(issue.endsAt)}` : ""}`
            : issue.endsAt && `Until ${formatDateTime(issue.endsAt)}`,
        ]
          .filter(Boolean)
          .join(" · ")}
      </span>
      {issue.message && <span className="mt-1 block max-h-40 overflow-y-auto whitespace-pre-line text-xs text-muted-dim">{issue.message}</span>}
    </MapPopup>
  );
});
