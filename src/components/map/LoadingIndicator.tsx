"use client";

import type { IControl } from "maplibre-gl";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Spinner } from "../ui/controls";
import { useGL } from "./gl";

/** One thing the map is waiting on; `first` when it has nothing to show yet (as opposed to refreshing). */
export interface Busy {
  name: string;
  first: boolean;
}

/** Wait this long before showing, so a quick refresh doesn't flash it… */
const SHOW_AFTER_MS = 300;
/** …and once shown, keep it up at least this long, so it doesn't flicker. */
const MIN_SHOWN_MS = 800;

/**
 * Whether the map is still fetching tiles for what's on screen: the basemap,
 * terrain, and the radar and forecast frames (the hidden ones preload too).
 */
function useTilesLoading(): boolean {
  const { map } = useGL();
  const [loading, setLoading] = useState(false);
  useEffect(() => {
    const check = () => setLoading(!map.areTilesLoaded());
    const idle = () => setLoading(false);
    map.on("dataloading", check);
    map.on("data", check);
    map.on("idle", idle);
    check();
    return () => {
      map.off("dataloading", check);
      map.off("data", check);
      map.off("idle", idle);
    };
  }, [map]);
  return loading;
}

/** `on`, held back by `SHOW_AFTER_MS` going up and kept up for `MIN_SHOWN_MS`. */
function useSteady(on: boolean): boolean {
  const [shown, setShown] = useState(false);
  const [since, setSince] = useState(0);
  useEffect(() => {
    if (on === shown) return;
    const wait = on ? SHOW_AFTER_MS : Math.max(0, since + MIN_SHOWN_MS - Date.now());
    const id = window.setTimeout(() => {
      setShown(on);
      if (on) setSince(Date.now());
    }, wait);
    return () => window.clearTimeout(id);
  }, [on, shown, since]);
  return shown;
}

/**
 * A spinning badge in the map's bottom-right corner while anything is on its
 * way — layer data or map tiles — the way a game shows it's loading or saving.
 * It's a MapLibre control, so it stacks above the zoom buttons instead of
 * guessing at their size; React renders into it through a portal.
 */
export function MapLoadingIndicator({ busy }: { busy: Busy[] }) {
  const { map } = useGL();
  // The map only ever renders client-side, so `document` is there.
  const [host] = useState(() => {
    const el = document.createElement("div");
    el.className = "maplibregl-ctrl";
    return el;
  });
  useEffect(() => {
    const control: IControl = { onAdd: () => host, onRemove: () => host.remove() };
    // Bottom controls stack upward, so the last added sits on top of the zoom buttons.
    map.addControl(control, "bottom-right");
    return () => {
      map.removeControl(control);
    };
  }, [map, host]);

  const tiles = useTilesLoading();
  const all = tiles ? [...busy, { name: "map", first: false }] : busy;
  const shown = useSteady(all.length > 0);
  // Keep the last label while fading out, rather than going blank mid-fade.
  const [label, setLabel] = useState("");
  const names = all.map((b) => b.name).join(", ");
  const next = all.length > 0 ? `${all.some((b) => b.first) ? "Loading" : "Updating"} ${names}` : label;
  if (next !== label) setLabel(next);

  return createPortal(
    // Hidden from screen readers: tiles come and go with every pan, and it would chatter.
    <div
      aria-hidden="true"
      className={`pointer-events-none flex items-center gap-2 rounded-full border border-line bg-ink/85 p-1 text-xs text-muted shadow-lg backdrop-blur-md transition-opacity duration-300 sm:pl-3 ${
        shown ? "opacity-100" : "opacity-0"
      }`}
    >
      {/* On a phone, just the spinner: the legends need the width. */}
      <span className="hidden max-w-56 truncate sm:inline">{label}…</span>
      <Spinner className="h-[19px] w-[19px] text-accent" />
    </div>,
    host,
  );
}
