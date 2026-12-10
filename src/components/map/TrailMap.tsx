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
  type LngLat,
  type LngLatBoundsLike,
  type MapMouseEvent,
} from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { useEffect, useMemo, useRef, useState } from "react";
import { buildStyle } from "@/lib/map-style";
import type { TerrainStatus } from "@/lib/resort-conditions";
import { statusMap, trailMapSite, trailMapUrl, type StatusProps, type TrailMapProps } from "@/lib/trail-map";
import { TRAIL_SYMBOL } from "@/lib/trail-symbols";
import { useTheme } from "../providers/useTheme";
import { ErrorNote, Loading } from "../ui/controls";

/**
 * A resort's runs and lifts on a small map of their own, colored by the
 * resort's status: open runs bold in their sign's color, closed ones a flat
 * grey, and runs the report doesn't name fainter still. Lifts likewise: open
 * ones a solid line in the lift color, closed ones grey and dashed.
 */

setWorkerUrl(`/map-worker?v=${getVersion()}`);

const SOURCE = "trails";
const PEAKS = "peaks";
const LIT = "lit";
const LAYERS = {
  casing: "runs-casing",
  runs: "runs",
  lifts: "lifts",
  litGlow: "lit-glow",
  litCasing: "lit-casing",
  litRuns: "lit-runs",
  litLifts: "lit-lifts",
  labels: "labels",
  peaks: "peaks",
} as const;

/**
 * Closed runs are a flat grey, never a faded sign color, so they can't pass
 * for open ones; dark enough (light enough, in the dark theme) to read
 * against the hillshade, with an outline in the page's color behind every run.
 */
const INK = {
  // Mid greys: well apart from black-diamond runs, drawn near-black (near-white in the dark theme).
  light: { closed: "#7b838a", unlisted: "#adb5bd", casing: "#ffffff" },
  dark: { closed: "#7d858d", unlisted: "#4f565d", casing: "#0b0b10" },
} as const;
/** Room around the runs when framing them, in pixels. */
const PADDING = 12;
const ATTRIBUTION =
  '<a href="https://openskimap.org" target="_blank" rel="noreferrer noopener">OpenSkiMap</a> · © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer noopener">OpenStreetMap contributors</a>';

const STATUS_TEXT: Record<StatusProps["status"], string> = {
  open: "Open",
  hold: "On hold",
  closed: "Closed",
  unlisted: "Not in the resort's report",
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

/** Every point of the runs and lifts. */
function points(shapes: Shapes): Position[] {
  const out: Position[] = [];
  const walk = (c: unknown): void => {
    if (Array.isArray(c) && typeof c[0] === "number") out.push(c as Position);
    else if (Array.isArray(c)) c.forEach(walk);
  };
  for (const f of shapes.features) if ("coordinates" in f.geometry) walk(f.geometry.coordinates);
  return out;
}

/**
 * Zoom and center so the runs fill the map. `fitBounds` frames a tilted map
 * as if it were flat, leaving the resort small; here the runs' points are
 * projected as drawn, and the camera nudged until they reach the edges. A
 * few rounds settle it, since tilt makes the near side grow faster.
 */
function fill(gl: GLMap, pts: Position[], padding: number, top: number) {
  const { clientWidth: w, clientHeight: h } = gl.getContainer();
  for (let i = 0; i < 4; i++) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const p of pts) {
      const { x, y } = gl.project(p as [number, number]);
      x0 = Math.min(x0, x);
      x1 = Math.max(x1, x);
      y0 = Math.min(y0, y);
      y1 = Math.max(y1, y);
    }
    const scale = Math.min((w - 2 * padding) / (x1 - x0), (h - padding - top) / (y1 - y0));
    if (!Number.isFinite(scale) || Math.abs(scale - 1) < 0.01) return;
    // The runs' middle goes to the middle of the space left once `top` is kept clear.
    const center = gl.unproject([(x0 + x1) / 2, (y0 + y1) / 2 - (top - padding) / 2]);
    gl.jumpTo({ center, zoom: Math.min(gl.getMaxZoom(), gl.getZoom() + Math.log2(scale)) });
  }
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
  // A run's sign, as in the Open trails list; a lift, or a run of no known difficulty, in words.
  const sign = p.kind === "run" && p.difficulty !== "other" ? TRAIL_SYMBOL[p.difficulty] : null;
  const words = [sign ? "" : p.kind === "lift" ? "Lift" : "Run", STATUS_TEXT[p.status], p.groomed && p.status === "open" ? "Groomed" : ""]
    .filter(Boolean)
    .join(" · ");
  if (sign) {
    const icon = document.createElement("span");
    icon.textContent = sign.glyph;
    icon.title = sign.label;
    icon.setAttribute("aria-label", sign.label);
    icon.setAttribute("role", "img");
    // Blacks take the full text color, not the line's muted grey.
    icon.className = sign.color ? "mr-1.5" : "mr-1.5 text-text";
    if (sign.color) icon.style.color = sign.color;
    detail.append(icon, words);
  } else {
    detail.textContent = words;
  }
  el.append(name, detail);
  return el;
}

export default function TrailMap({ resortId, terrain }: { resortId: string; terrain: TerrainStatus }) {
  const theme = useTheme();
  const { shapes, error } = useShapes(resortId);
  const container = useRef<HTMLDivElement>(null);
  const [map, setMap] = useState<GLMap | null>(null);
  const [full, setFull] = useState(false);
  /** Resize the map to its box and frame the resort again. */
  const reframe = useRef<(() => void) | null>(null);
  /** Redraw the lit run or lift from the latest status. */
  const relight = useRef<(() => void) | null>(null);

  const status = useMemo(
    () => (shapes ? statusMap(resortId, shapes, terrain, theme) : null),
    [resortId, shapes, terrain, theme],
  );
  const statusRef = useRef(status);
  const box = useMemo(() => (shapes ? bounds(shapes) : null), [shapes]);
  const site = trailMapSite(resortId);
  const peaks = site.peaks;
  const bearing = site.view?.bearing ?? 0;
  const pitch = site.view?.pitch ?? 0;

  // One map per theme: the basemap and the run colors both follow it.
  useEffect(() => {
    if (!box || !container.current) return;
    const gl = new GLMap({
      container: container.current,
      // Tilted, the mountains stand up in 3D, as from the base area.
      style: buildStyle({ theme, muted: false, terrain: pitch > 0 }),
      bounds: box,
      fitBoundsOptions: { padding: PADDING, bearing, pitch },
      maxZoom: 17,
      attributionControl: false,
      // Inside a scrolling sheet: one finger (or a plain wheel) scrolls the page, not the map.
      cooperativeGestures: true,
    });
    // Turned from north-up: a compass, to show which way is north and to turn back.
    gl.addControl(new NavigationControl({ showCompass: bearing !== 0 || pitch > 0, visualizePitch: true }), "top-right");
    gl.addControl(new AttributionControl({ compact: true }), "bottom-right");
    // The sheet may still be opening when the map measures itself: measure
    // again once the style is in, and frame the runs in the real size. The
    // style, not the first full render ("load"), so the runs show while
    // basemap tiles are still arriving.
    // Compact attribution opens itself on a wide map; start it folded.
    gl.once("load", () =>
      gl.getContainer().querySelector(".maplibregl-ctrl-attrib")?.classList.remove("maplibregl-compact-show"),
    );
    // Room at the top for the farthest mountain's name.
    const frame = () => {
      gl.fitBounds(box, { padding: PADDING, bearing, pitch, animate: false });
      if (pitch > 0 && shapes) fill(gl, points(shapes), PADDING, PADDING + 24);
    };
    reframe.current = () => {
      gl.resize();
      frame();
    };
    gl.once("style.load", () => {
      gl.resize();
      frame();
      // Again once the terrain is in, since raising the mountains moves them on screen.
      if (pitch > 0) gl.once("idle", frame);
      // Ids by position: the run under the pointer is found again in `status` by its id.
      gl.addSource(SOURCE, {
        type: "geojson",
        data: { type: "FeatureCollection", features: [] },
        attribution: ATTRIBUTION,
        generateId: true,
      });
      // The run or lift under the pointer, and the one tapped: drawn again on top, bolder.
      gl.addSource(LIT, { type: "geojson", data: { type: "FeatureCollection", features: [] } });
      const isRun = ["==", ["get", "kind"], "run"];
      const isLift = ["==", ["get", "kind"], "lift"];
      const isOpen = ["==", ["get", "status"], "open"];
      const ink = INK[theme];
      // Open and on-hold runs in their sign's color; closed ones a flat grey.
      const runColor = ["match", ["get", "status"], "closed", ink.closed, "unlisted", ink.unlisted, ["get", "color"]];
      const isUp = ["any", isOpen, ["==", ["get", "status"], "hold"]];
      // Running (or on hold) lifts solid in the lift color; closed ones grey and dashed,
      // so a glance tells which are turning.
      const liftColor = ["match", ["get", "status"], "closed", ink.closed, "unlisted", ink.unlisted, ["get", "color"]];
      const liftDash = ["case", isUp, ["literal", [1, 0]], ["literal", [3, 1.5]]];
      /**
       * A line width at zoom 12 and 16: open runs bold, closed a step thinner;
       * `lift`, a lift's fixed width. (Zoom can't sit inside a `case`, so the case goes in each stop.)
       */
      const runWidth = (grow: number, add: number, lift?: number) => {
        const at = (open: number, closed: number) => {
          const run = ["case", isUp, open * grow + add, closed * grow + add];
          return lift === undefined ? run : ["case", isLift, lift, run];
        };
        return ["interpolate", ["linear"], ["zoom"], 12, at(2.5, 1.6), 16, at(6, 3.5)];
      };
      const round = { "line-join": "round", "line-cap": "round" } as const;
      // Under every run, an outline in the page's color, so grey closed runs
      // still stand off the grey hillshade.
      gl.addLayer({
        id: LAYERS.casing,
        type: "line",
        source: SOURCE,
        filter: isRun as never,
        layout: { ...round, "line-sort-key": ["case", isOpen, 1, 0] as never },
        paint: {
          "line-color": ink.casing,
          "line-width": runWidth(1, 2.5) as never,
          "line-opacity": ["match", ["get", "status"], "unlisted", 0.4, 0.85] as never,
        },
      });
      gl.addLayer({
        id: LAYERS.runs,
        type: "line",
        source: SOURCE,
        filter: isRun as never,
        layout: { ...round, "line-sort-key": ["case", isOpen, 1, 0] as never },
        paint: {
          "line-color": runColor as never,
          "line-width": runWidth(1, 0) as never,
          "line-opacity": ["match", ["get", "status"], "hold", 0.75, "unlisted", 0.5, 1] as never,
        },
      });
      gl.addLayer({
        id: LAYERS.lifts,
        type: "line",
        source: SOURCE,
        filter: isLift as never,
        paint: {
          "line-color": liftColor as never,
          "line-width": ["case", isUp, 2, 1.5] as never,
          "line-opacity": ["match", ["get", "status"], "open", 1, "hold", 0.75, "unlisted", 0.5, 0.85] as never,
          "line-dasharray": liftDash as never,
        },
      });
      // The lit run or lift: a soft glow in its own color, an outline, and the line at full strength.
      gl.addLayer({
        id: LAYERS.litGlow,
        type: "line",
        source: LIT,
        layout: round,
        paint: {
          "line-color": ["case", isLift, liftColor, runColor] as never,
          "line-width": runWidth(1.6, 9, 12) as never,
          "line-opacity": 0.3,
          "line-blur": 3,
        },
      });
      gl.addLayer({
        id: LAYERS.litCasing,
        type: "line",
        source: LIT,
        layout: round,
        paint: { "line-color": ink.casing, "line-width": runWidth(1.6, 3, 6) as never },
      });
      gl.addLayer({
        id: LAYERS.litRuns,
        type: "line",
        source: LIT,
        filter: isRun as never,
        layout: round,
        paint: { "line-color": runColor as never, "line-width": runWidth(1.6, 0) as never },
      });
      gl.addLayer({
        id: LAYERS.litLifts,
        type: "line",
        source: LIT,
        filter: isLift as never,
        paint: { "line-color": liftColor as never, "line-width": 3.5, "line-dasharray": liftDash as never },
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
      if (peaks?.length) {
        gl.addSource(PEAKS, {
          type: "geojson",
          data: {
            type: "FeatureCollection",
            features: peaks.map((p) => ({ type: "Feature", geometry: { type: "Point", coordinates: p.at }, properties: { name: p.name } })),
          },
        });
        gl.addLayer({
          id: LAYERS.peaks,
          type: "symbol",
          source: PEAKS,
          layout: {
            "text-field": ["get", "name"],
            "text-font": ["Noto Sans Bold"],
            "text-size": 13,
            "text-transform": "uppercase",
            "text-letter-spacing": 0.08,
            // Mountain names always show; run names give way to them.
            "text-allow-overlap": true,
            "text-ignore-placement": true,
            "text-anchor": "bottom",
            "text-offset": [0, -0.4],
            "text-pitch-alignment": "viewport",
          },
          paint: {
            "text-color": theme === "dark" ? "#ffffff" : "#0b0b10",
            "text-halo-color": theme === "dark" ? "#0b0b10" : "#ffffff",
            "text-halo-width": 2,
          },
        });
      }
      setMap(gl);
    });

    /** The run or lift under a point, with a little slack for a finger. */
    const featureAt = (e: MapMouseEvent) => {
      const pad = 6;
      return gl.queryRenderedFeatures(
        [
          [e.point.x - pad, e.point.y - pad],
          [e.point.x + pad, e.point.y + pad],
        ],
        { layers: [LAYERS.lifts, LAYERS.runs].filter((id) => gl.getLayer(id)) },
      )[0];
    };
    // The hovered and the tapped run or lift, by id (its place in `status`).
    let hovered: number | undefined;
    let selected: number | undefined;
    const showLit = () => {
      const all = statusRef.current?.features.features ?? [];
      const ids = [...new Set([selected, hovered])].filter((id): id is number => id !== undefined && id < all.length);
      (gl.getSource(LIT) as GeoJSONSource | undefined)?.setData({ type: "FeatureCollection", features: ids.map((id) => all[id]) });
    };
    relight.current = showLit;
    const hover = (id: string | number | undefined) => {
      const next = typeof id === "number" ? id : undefined;
      if (next === hovered) return;
      hovered = next;
      showLit();
    };
    const select = (id: string | number | undefined) => {
      selected = typeof id === "number" ? id : undefined;
      showLit();
    };

    /*
     * Tooltips are a mode, toggled by clicking a run or lift. Off, hovering
     * only highlights. Clicking one turns them on and pins its details where
     * it was clicked; from then on, hovering another run swaps that for the
     * hovered run's tooltip (one at a time, following the pointer). Clicking a
     * run again, or empty map, or the pinned one's ×, turns them off.
     */
    let tipsOn = false;
    let popup: Popup | null = null;
    let popupFor: string | number | undefined;
    let pinned = false;

    const closeTip = () => {
      const old = popup;
      popup = null;
      popupFor = undefined;
      old?.remove();
      select(undefined);
    };
    const tipsOff = () => {
      tipsOn = false;
      closeTip();
    };
    const showTip = (f: { id?: string | number; properties: unknown }, at: LngLat, pin: boolean) => {
      if (popup && popupFor === f.id && pinned === pin) {
        if (!pin) popup.setLngLat(at);
        return;
      }
      closeTip();
      const p = new Popup({
        closeButton: pin,
        closeOnClick: false,
        focusAfterOpen: false,
        maxWidth: "240px",
        offset: pin ? undefined : 14,
        // A hover tooltip lets clicks through to the run under it.
        className: pin ? undefined : "pointer-events-none",
      })
        .setLngLat(at)
        .setDOMContent(popupContent(f.properties as StatusProps))
        .addTo(gl);
      // Its × turns the tooltips off; closing it to show another doesn't.
      p.on("close", () => popup === p && tipsOff());
      popup = p;
      popupFor = f.id;
      pinned = pin;
      select(f.id);
    };

    gl.on("mousemove", (e) => {
      const f = featureAt(e);
      hover(f?.id);
      gl.getCanvas().style.cursor = f ? "pointer" : "";
      if (!tipsOn) return;
      if (f) {
        // Back on the clicked run: its pinned details stay as they are.
        if (!(pinned && f.id === popupFor)) showTip(f, e.lngLat, false);
      } else if (!pinned) {
        closeTip();
      }
    });
    gl.on("mouseout", () => {
      hover(undefined);
      gl.getCanvas().style.cursor = "";
      if (!pinned) closeTip();
    });

    gl.on("click", (e) => {
      const f = featureAt(e);
      if (!f) return tipsOff();
      // A tap has no hover to move the tooltip along, so tapping another run
      // switches to it; only tapping the pinned one again turns tooltips off.
      const touch = (e.originalEvent as PointerEvent).pointerType === "touch";
      if (tipsOn && !(touch && !(pinned && f.id === popupFor))) return tipsOff();
      tipsOn = true;
      showTip(f, e.lngLat, true);
    });
    return () => {
      closeTip();
      reframe.current = null;
      relight.current = null;
      gl.remove();
      setMap(null);
    };
  }, [box, shapes, theme, peaks, bearing, pitch]);

  // New status (every poll) only resets the data, not the map.
  useEffect(() => {
    statusRef.current = status;
    if (map && status) (map.getSource(SOURCE) as GeoJSONSource | undefined)?.setData(status.features);
    relight.current?.();
  }, [map, status]);

  // Full screen: the map takes the window, drags with one finger, and is framed for its new size.
  useEffect(() => {
    if (!map) return;
    if (full) map.cooperativeGestures.disable();
    else map.cooperativeGestures.enable();
    reframe.current?.();
  }, [map, full]);

  // Escape leaves full screen first, before the sheet underneath can close on it.
  useEffect(() => {
    if (!full) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      setFull(false);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [full]);

  if (error) return <ErrorNote>{error}</ErrorNote>;

  const key = (
    <ul
      className={
        full
          ? "absolute bottom-2 left-2 z-10 flex max-w-[calc(100%-4rem)] flex-wrap gap-x-3 gap-y-1 rounded-lg bg-surface/90 px-2.5 py-1.5 text-xs text-muted shadow mb-[env(safe-area-inset-bottom)]"
          : "mt-1.5 flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted"
      }
      aria-label="Map key"
    >
      <li className="flex items-center gap-1.5">
        <span className="inline-block h-1 w-5 rounded-full bg-[#1c7ed6]" />
        Open
      </li>
      <li className="flex items-center gap-1.5">
        <span className="inline-block h-0.5 w-5 rounded-full" style={{ backgroundColor: INK[theme].closed }} />
        Closed
      </li>
      <li className="flex items-center gap-1.5">
        <span
          className="inline-block h-0.5 w-5"
          style={{ backgroundImage: `repeating-linear-gradient(90deg, ${theme === "dark" ? "#ffd43b" : "#c92a2a"} 0 6px, transparent 6px 9px)` }}
        />
        Lift
      </li>
      {!full && <li className="text-muted-dim">Tap a run for its name and status; tap again to stop</li>}
    </ul>
  );

  return (
    <div className="mt-3">
      <div
        className={
          full
            ? "fixed inset-0 z-[1100] overflow-hidden bg-surface-2"
            : "relative h-80 overflow-hidden rounded-xl border border-line bg-surface-2"
        }
        role={full ? "dialog" : undefined}
        aria-modal={full ? true : undefined}
        aria-label={full ? "Trail map, full screen" : undefined}
      >
        {/* Sized with h-full, not inset-0: MapLibre's stylesheet makes its container position: relative. */}
        <div ref={container} className="h-full w-full" aria-label="Trail map" role="region" />
        {!map && (
          <div className="absolute inset-0 flex items-center justify-center">
            <Loading>Drawing the trail map…</Loading>
          </div>
        )}
        {map && (
          <button
            type="button"
            onClick={() => setFull((f) => !f)}
            aria-label={full ? "Exit full screen" : "Full screen map"}
            title={full ? "Exit full screen (Esc)" : "Full screen"}
            aria-pressed={full}
            className="absolute left-2.5 top-2.5 z-10 mt-[env(safe-area-inset-top)] flex h-[29px] w-[29px] items-center justify-center rounded-[4px] border border-line bg-surface-2 text-text hover:bg-surface"
          >
            <svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
              {full ? (
                <path d="M8 3v5H3M12 3v5h5M8 17v-5H3M12 17v-5h5" />
              ) : (
                <path d="M3 8V3h5M17 8V3h-5M3 12v5h5M17 12v5h-5" />
              )}
            </svg>
          </button>
        )}
        {full && key}
      </div>
      {!full && key}
      {status && status.unmatched.length > 0 && (
        <p className="mt-1 text-xs text-muted-dim">
          Not on the map (OpenStreetMap doesn&rsquo;t have them): {status.unmatched.join(", ")}.
        </p>
      )}
    </div>
  );
}
