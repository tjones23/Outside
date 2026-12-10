"use client";

import type { FeatureCollection, Geometry, Position } from "geojson";
import {
  AttributionControl,
  getVersion,
  Map as GLMap,
  NavigationControl,
  Popup,
  setWorkerUrl,
  type GeoJSONSource,
  type LngLatBoundsLike,
  type MapMouseEvent,
} from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { useEffect, useMemo, useRef, useState } from "react";
import { buildStyle } from "@/lib/map-style";
import type { TerrainStatus } from "@/lib/resort-conditions";
import { statusMap, trailMapUrl, type StatusProps, type TrailMapProps } from "@/lib/trail-map";
import { useTheme } from "../providers/useTheme";
import { ErrorNote, Loading } from "../ui/controls";

/**
 * A resort's runs and lifts on a small map of their own, colored by the
 * resort's status: open runs bold in their sign's color, closed ones faint
 * and dashed, and runs the report doesn't name fainter still.
 */

setWorkerUrl(`/map-worker?v=${getVersion()}`);

const SOURCE = "trails";
const LAYERS = { runs: "runs", lifts: "lifts", labels: "labels" } as const;
const ATTRIBUTION =
  '<a href="https://openskimap.org" target="_blank" rel="noreferrer noopener">OpenSkiMap</a> · © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer noopener">OpenStreetMap contributors</a>';

const STATUS_TEXT: Record<StatusProps["status"], string> = {
  open: "Open",
  hold: "On hold",
  closed: "Closed",
  unlisted: "Not in the resort's report",
};

const DIFFICULTY_TEXT: Record<StatusProps["difficulty"], string> = {
  green: "Green",
  blue: "Blue",
  "blue-black": "Blue-black",
  black: "Black",
  "double-black": "Double black",
  park: "Terrain park",
  other: "",
};

type Shapes = FeatureCollection<Geometry, TrailMapProps>;

function bounds(shapes: Shapes): LngLatBoundsLike | null {
  let w = Infinity, s = Infinity, e = -Infinity, n = -Infinity;
  const visit = (p: Position) => {
    w = Math.min(w, p[0]);
    e = Math.max(e, p[0]);
    s = Math.min(s, p[1]);
    n = Math.max(n, p[1]);
  };
  const walk = (c: unknown): void => {
    if (Array.isArray(c) && typeof c[0] === "number") visit(c as Position);
    else if (Array.isArray(c)) c.forEach(walk);
  };
  for (const f of shapes.features) if ("coordinates" in f.geometry) walk(f.geometry.coordinates);
  return Number.isFinite(w) ? [w, s, e, n] : null;
}

/**
 * Shapes files by resort. They're static, built with the app and only
 * changed by a new build, so one load per resort per page is enough; a
 * failed load is forgotten so the next open tries again.
 */
const shapesLoads = new Map<string, Promise<Shapes>>();

function loadShapes(resortId: string): Promise<Shapes> {
  let load = shapesLoads.get(resortId);
  if (!load) {
    load = fetch(trailMapUrl(resortId)).then((r) =>
      r.ok ? (r.json() as Promise<Shapes>) : Promise.reject(new Error(`HTTP ${r.status}`)),
    );
    load.catch(() => shapesLoads.delete(resortId));
    shapesLoads.set(resortId, load);
  }
  return load;
}

/** The shapes file, loaded once per resort. */
function useShapes(resortId: string): { shapes: Shapes | null; error: string | null } {
  const [state, setState] = useState<{ id: string; shapes: Shapes | null; error: string | null }>({
    id: resortId,
    shapes: null,
    error: null,
  });
  useEffect(() => {
    let live = true;
    loadShapes(resortId)
      .then((shapes) => live && setState({ id: resortId, shapes, error: null }))
      .catch(() => live && setState({ id: resortId, shapes: null, error: "The trail map didn't load." }));
    return () => {
      live = false;
    };
  }, [resortId]);
  return state.id === resortId ? state : { shapes: null, error: null };
}

function popupContent(p: StatusProps): HTMLElement {
  const el = document.createElement("div");
  const name = document.createElement("strong");
  name.textContent = p.name ?? (p.kind === "lift" ? "Unnamed lift" : "Unnamed run");
  const detail = document.createElement("div");
  detail.className = "text-xs text-muted";
  const kind = p.kind === "lift" ? "Lift" : DIFFICULTY_TEXT[p.difficulty] || "Run";
  detail.textContent = [kind, STATUS_TEXT[p.status], p.groomed && p.status === "open" ? "Groomed" : ""]
    .filter(Boolean)
    .join(" · ");
  el.append(name, detail);
  return el;
}

export default function TrailMap({ resortId, terrain }: { resortId: string; terrain: TerrainStatus }) {
  const theme = useTheme();
  const { shapes, error } = useShapes(resortId);
  const container = useRef<HTMLDivElement>(null);
  const [map, setMap] = useState<GLMap | null>(null);

  const status = useMemo(
    () => (shapes ? statusMap(resortId, shapes, terrain, theme) : null),
    [resortId, shapes, terrain, theme],
  );
  const box = useMemo(() => (shapes ? bounds(shapes) : null), [shapes]);

  // One map per theme: the basemap and the run colors both follow it.
  useEffect(() => {
    if (!box || !container.current) return;
    const gl = new GLMap({
      container: container.current,
      style: buildStyle({ theme, muted: false, terrain: false }),
      bounds: box,
      fitBoundsOptions: { padding: 16 },
      maxZoom: 17,
      attributionControl: false,
      // Inside a scrolling sheet: one finger (or a plain wheel) scrolls the page, not the map.
      cooperativeGestures: true,
    });
    gl.addControl(new NavigationControl({ showCompass: false }), "top-right");
    gl.addControl(new AttributionControl({ compact: true }), "bottom-right");
    // The sheet may still be opening when the map measures itself: measure
    // again once the style is in, and frame the runs in the real size. The
    // style, not the first full render ("load"), so the runs show while
    // basemap tiles are still arriving.
    // Compact attribution opens itself on a wide map; start it folded.
    gl.once("load", () =>
      gl.getContainer().querySelector(".maplibregl-ctrl-attrib")?.classList.remove("maplibregl-compact-show"),
    );
    gl.once("style.load", () => {
      gl.resize();
      gl.fitBounds(box, { padding: 16, animate: false });
      gl.addSource(SOURCE, { type: "geojson", data: { type: "FeatureCollection", features: [] }, attribution: ATTRIBUTION });
      const isRun = ["==", ["get", "kind"], "run"];
      const isOpen = ["==", ["get", "status"], "open"];
      gl.addLayer({
        id: LAYERS.runs,
        type: "line",
        source: SOURCE,
        filter: isRun as never,
        layout: { "line-join": "round", "line-cap": "round", "line-sort-key": ["case", isOpen, 1, 0] as never },
        paint: {
          "line-color": ["get", "color"],
          "line-width": ["interpolate", ["linear"], ["zoom"], 12, ["case", isOpen, 2.5, 1.2], 16, ["case", isOpen, 6, 2.5]] as never,
          "line-opacity": ["match", ["get", "status"], "open", 1, "hold", 0.7, "closed", 0.3, 0.15] as never,
        },
      });
      gl.addLayer({
        id: LAYERS.lifts,
        type: "line",
        source: SOURCE,
        filter: ["==", ["get", "kind"], "lift"],
        paint: {
          "line-color": ["get", "color"],
          "line-width": ["case", isOpen, 2, 1.2] as never,
          "line-opacity": ["case", isOpen, 1, 0.5] as never,
          "line-dasharray": [3, 1.5],
        },
      });
      gl.addLayer({
        id: LAYERS.labels,
        type: "symbol",
        source: SOURCE,
        filter: ["all", isOpen, ["has", "name"]] as never,
        minzoom: 13,
        layout: {
          "symbol-placement": "line",
          "text-field": ["get", "name"],
          "text-font": ["Noto Sans Bold"],
          "text-size": 11,
          "text-max-angle": 40,
        },
        paint: {
          "text-color": theme === "dark" ? "#f1f3f5" : "#212529",
          "text-halo-color": theme === "dark" ? "#0b0b10" : "#ffffff",
          "text-halo-width": 1.5,
        },
      });
      setMap(gl);
    });

    let popup: Popup | null = null;
    const click = (e: MapMouseEvent) => {
      const pad = 6;
      const f = gl.queryRenderedFeatures(
        [
          [e.point.x - pad, e.point.y - pad],
          [e.point.x + pad, e.point.y + pad],
        ],
        { layers: [LAYERS.lifts, LAYERS.runs].filter((id) => gl.getLayer(id)) },
      )[0];
      popup?.remove();
      if (!f) return;
      popup = new Popup({ focusAfterOpen: false, maxWidth: "240px" })
        .setLngLat(e.lngLat)
        .setDOMContent(popupContent(f.properties as StatusProps))
        .addTo(gl);
    };
    gl.on("click", click);
    return () => {
      popup?.remove();
      gl.remove();
      setMap(null);
    };
  }, [box, theme]);

  // New status (every poll) only resets the data, not the map.
  useEffect(() => {
    if (map && status) (map.getSource(SOURCE) as GeoJSONSource | undefined)?.setData(status.features);
  }, [map, status]);

  if (error) return <ErrorNote>{error}</ErrorNote>;

  return (
    <div className="mt-3">
      <div className="relative h-80 overflow-hidden rounded-xl border border-line bg-surface-2">
        {/* Sized with h-full, not inset-0: MapLibre's stylesheet makes its container position: relative. */}
        <div ref={container} className="h-full w-full" aria-label="Trail map" role="region" />
        {!map && (
          <div className="absolute inset-0 flex items-center justify-center">
            <Loading>Drawing the trail map…</Loading>
          </div>
        )}
      </div>
      <ul className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted" aria-label="Map key">
        <li className="flex items-center gap-1.5">
          <span className="inline-block h-1 w-5 rounded-full bg-[#1c7ed6]" />
          Open
        </li>
        <li className="flex items-center gap-1.5">
          <span className="inline-block h-0.5 w-5 rounded-full bg-[#1c7ed6] opacity-40" />
          Closed
        </li>
        <li className="flex items-center gap-1.5">
          <span
            className="inline-block h-0.5 w-5"
            style={{ backgroundImage: `repeating-linear-gradient(90deg, ${theme === "dark" ? "#ffd43b" : "#c92a2a"} 0 6px, transparent 6px 9px)` }}
          />
          Lift
        </li>
        <li className="text-muted-dim">Tap a run for its name and status</li>
      </ul>
      {status && status.unmatched.length > 0 && (
        <p className="mt-1 text-xs text-muted-dim">
          Not on the map (OpenStreetMap doesn&rsquo;t have them): {status.unmatched.join(", ")}.
        </p>
      )}
    </div>
  );
}
