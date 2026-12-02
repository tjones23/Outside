"use client";

import { memo, useMemo, useState } from "react";
import { collection, point } from "@/lib/map-features";
import type { RoadsData } from "@/lib/roads";
import type { Theme } from "@/lib/theme";
import type { SavedLocation, StormAlert, StormReport } from "@/lib/types";
import { PlaceSheet } from "../PlaceSheet";
import { usePoll } from "../providers/usePoll";
import { useResortData } from "../providers/useResortData";
import { MapPopup, PopupButton, useOverlay, useOverlayClick, type OverlayLayer } from "./gl";
import { SAVED_PLACE_ICON } from "./icons";

/**
 * The viewer's saved places: a star each, named once the map is close enough
 * for the names to fit. Tap one for its name, then its full place sheet —
 * forecast, snow and nearby storms — without leaving the map.
 */

const LABEL: Record<Theme, { color: string; halo: string }> = {
  dark: { color: "#ffffff", halo: "rgb(0 0 0 / 0.85)" },
  light: { color: "#1a1a1a", halo: "rgb(255 255 255 / 0.95)" },
};

const PLACE_LAYERS: OverlayLayer[] = [
  {
    id: "stars",
    type: "symbol",
    layout: {
      "icon-image": SAVED_PLACE_ICON,
      "icon-size": ["interpolate", ["linear"], ["zoom"], 3, 0.75, 7, 1],
      // Few, and the viewer's own: always drawn, even over each other.
      "icon-allow-overlap": true,
      "icon-ignore-placement": true,
      // Names from about a state's zoom, beside the star wherever there's room
      // (a resort's name often sits on the basemap's own label for it); one
      // that can't fit anywhere drops out, its star stays.
      "text-field": ["step", ["zoom"], "", 5, ["get", "name"]],
      "text-font": ["Noto Sans Bold"],
      "text-size": 12,
      "text-variable-anchor": ["left", "right", "top", "bottom"],
      "text-radial-offset": 1.1,
      "text-justify": "auto",
      "text-max-width": 10,
      "text-optional": true,
    },
    paint: {
      "text-color": ["get", "tc"],
      "text-halo-color": ["get", "th"],
      "text-halo-width": 1.5,
    },
  },
];

export const SavedPlacesLayer = memo(function SavedPlacesLayer({
  places,
  theme,
  onOpen,
}: {
  places: SavedLocation[];
  theme: Theme;
  onOpen: (place: SavedLocation) => void;
}) {
  const features = useMemo(() => {
    const { color, halo } = LABEL[theme];
    return collection(places.map((p, i) => point([p.lat, p.lon], { i, name: p.name, tc: color, th: halo })));
  }, [places, theme]);
  useOverlay("places", "places", features, PLACE_LAYERS);

  const [pickedId, setPickedId] = useState<string | null>(null);
  useOverlayClick("places", ["stars"], (feature) => setPickedId(places[Number(feature.properties.i)]?.id ?? null));
  // By id, so a rename shows and a removal closes it.
  const picked = pickedId === null ? null : places.find((p) => p.id === pickedId);
  if (!picked) return null;
  return (
    <MapPopup at={[picked.lat, picked.lon]} offset={14} onClose={() => setPickedId((id) => (id === picked.id ? null : id))}>
      <strong className="block">
        <span aria-hidden="true" className="text-accent">
          ★
        </span>{" "}
        {picked.name}
      </strong>
      <span className="block text-muted">{picked.resortId ? "Saved ski resort" : "Saved place"}</span>
      <PopupButton onClick={() => onOpen(picked)} />
    </MapPopup>
  );
});

const MINUTE = 60 * 1000;

/**
 * A saved place opened from the map: the same sheet as on the Places page.
 * A saved resort also gets its resort details and, in Colorado, the drive.
 */
export function SavedPlaceSheet({
  place,
  alerts,
  reports,
  onClose,
}: {
  place: SavedLocation;
  alerts: StormAlert[];
  reports: StormReport[];
  onClose: () => void;
}) {
  const isResort = place.resortId !== undefined;
  const data = useResortData(isResort);
  const resort = isResort ? (data?.resorts.find((r) => r.id === place.resortId) ?? null) : null;
  const roads = usePoll<RoadsData>(isResort ? "/api/roads" : null, 5 * MINUTE, { whenHidden: false, refreshToken: 0 });
  return (
    <PlaceSheet
      place={place}
      resort={resort}
      alerts={alerts}
      reports={reports}
      roads={isResort ? roads : undefined}
      onClose={onClose}
    />
  );
}
