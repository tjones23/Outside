"use client";

import { useState } from "react";
import { useFavoritesView, type FavoritesView } from "@/lib/client-store";
import { savedLocationStatus, type LocationStatus } from "@/lib/nearby";
import { midFt, moveInOrder, moveTo, type Resort } from "@/lib/resorts";
import type { ResortRoads } from "@/lib/roads";
import type { SnotelDepth } from "@/lib/snotel";
import { isSkiPlace, type LatLng, type SavedLocation, type StormAlert, type StormReport } from "@/lib/types";
import { CurrentWeatherTag } from "./CurrentWeatherTag";
import { PassBadge } from "./PassBadge";
import { RoadLine } from "./ResortRoads";
import { SnowDepthTag } from "./SnowDepthTag";
import type { LocationState } from "./providers/LocationProvider";
import { Button, EmptyState, Segmented } from "./ui/controls";
import { DRAG_HANDLE_CLASS, useDragReorder } from "./useDragReorder";

function StatusLine({ status }: { status: LocationStatus }) {
  return (
    <span
      className={`block text-sm ${status.tone === "reports" ? "text-watch" : status.tone === "quiet" ? "text-muted-dim" : ""}`}
      style={status.color ? { color: status.color } : undefined}
    >
      {status.label}
    </span>
  );
}

/**
 * Saved places (where you are pinned on top) or starred ski resorts, one group
 * at a time, each in the order you've put it, with a one-line storm status and,
 * on the right, the snow depth and past day's snow for resorts and places
 * marked for skiing, or this hour's weather for everywhere else.
 */
export function FavoritesList({
  locations,
  here,
  location,
  alerts,
  reports,
  resortsById,
  depths,
  roads,
  onOpen,
  onReorder,
}: {
  locations: SavedLocation[];
  here: LatLng | null;
  location: LocationState;
  alerts: StormAlert[];
  reports: StormReport[];
  resortsById: Map<string, Resort>;
  depths: SnotelDepth[] | null;
  /** Colorado resorts' drives by resort id; empty without COtrip. */
  roads: Record<string, ResortRoads>;
  /** A saved place's id, or "here". */
  onOpen: (target: string) => void;
  /** The shown group's ids in their new order; the other group stays put. */
  onReorder: (ids: string[]) => void;
}) {
  const { view, setView } = useFavoritesView();
  const [reordering, setReordering] = useState(false);
  const shown = locations.filter((l) => (view === "resorts") === (l.resortId !== undefined));
  const ids = shown.map((l) => l.id);
  const { rowProps, handleProps } = useDragReorder(
    ids,
    (id, index) => onReorder(moveTo(ids, ids.indexOf(id), index)),
    (id, delta) => onReorder(moveInOrder(ids, id, delta)),
  );

  const switchView = (next: FavoritesView) => {
    setReordering(false);
    setView(next);
  };

  return (
    <>
      <div className="mb-3 w-56">
        <Segmented<FavoritesView>
          label="Show favorite"
          value={view}
          onChange={switchView}
          options={[
            { value: "places", label: "Places" },
            { value: "resorts", label: "Resorts" },
          ]}
        />
      </div>

      {(view === "places" || shown.length > 0) && (
        <ul className="divide-y divide-line-soft overflow-hidden rounded-2xl border border-line bg-surface">
          {view === "places" && (
            <li>
              {here ? (
                <button
                  type="button"
                  onClick={() => onOpen("here")}
                  className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-surface-2"
                >
                  <span className="text-accent" aria-hidden="true">
                    ◉
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block font-medium">Where you are</span>
                    <StatusLine status={savedLocationStatus({ lat: here[0], lon: here[1] }, alerts, reports)} />
                  </span>
                  <CurrentWeatherTag lat={here[0]} lon={here[1]} />
                  <span className="text-muted-dim" aria-hidden="true">
                    ›
                  </span>
                </button>
              ) : (
                <div className="flex items-center gap-3 px-4 py-3">
                  <span className="text-muted-dim" aria-hidden="true">
                    ◎
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block font-medium">Where you are</span>
                    <span className="block text-sm text-muted-dim">
                      {!location.available
                        ? "Needs the HTTPS address."
                        : (location.error ?? "Share your location to see the weather where you are.")}
                    </span>
                  </span>
                  {location.available && (
                    <Button onClick={() => void location.request()} disabled={location.busy} className="px-3 py-1">
                      {location.busy ? "Locating…" : "Locate"}
                    </Button>
                  )}
                </div>
              )}
            </li>
          )}

          {shown.map((loc, i) => {
            const resort = loc.resortId ? resortsById.get(loc.resortId) : undefined;
            const status = savedLocationStatus(loc, alerts, reports);
            const content = (
              <>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-2">
                    <span className="truncate font-medium">{loc.name}</span>
                    {resort && <PassBadge pass={resort.pass} />}
                    {!loc.resortId && loc.skiing && (
                      <span
                        className="shrink-0 rounded-full border border-powder/60 bg-powder/15 px-1.5 text-[10px] font-semibold leading-4 text-powder"
                        title="Marked as a place to ski"
                      >
                        Ski
                      </span>
                    )}
                  </span>
                  <StatusLine status={status} />
                  <RoadLine roads={resort ? roads[resort.id] : undefined} />
                </span>
                {isSkiPlace(loc) ? (
                  <SnowDepthTag
                    depths={depths}
                    lat={loc.lat}
                    lon={loc.lon}
                    elevationFt={resort ? midFt(resort) : null}
                    resortId={resort?.id}
                  />
                ) : (
                  <CurrentWeatherTag lat={loc.lat} lon={loc.lon} />
                )}
              </>
            );
            return (
              <li key={loc.id} {...rowProps(loc.id, i, reordering)}>
                {reordering ? (
                  <div className="flex items-center gap-3 px-4 py-3">
                    {content}
                    <button {...handleProps(loc.id, loc.name, i)} className={`-my-2 -mr-2 ${DRAG_HANDLE_CLASS}`}>
                      <span aria-hidden="true">⠿</span>
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => onOpen(loc.id)}
                    className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-surface-2"
                  >
                    {content}
                    <span className="text-muted-dim" aria-hidden="true">
                      ›
                    </span>
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {shown.length === 0 ? (
        <div className={view === "places" ? "mt-4" : undefined}>
          {view === "places" ? (
            <EmptyState title="No saved places">
              Save home, work or anywhere else to see at a glance when a warning covers it, storms were reported nearby,
              or snow is on the way.
            </EmptyState>
          ) : (
            <EmptyState title="No favorite resorts">
              Star a resort in the Ski resorts tab to keep an eye on its snow, storms and drive here.
            </EmptyState>
          )}
        </div>
      ) : (
        shown.length > 1 && (
          <div className="mt-3 flex justify-end">
            <Button variant="ghost" onClick={() => setReordering((r) => !r)} className="px-3 py-1">
              {reordering ? "Done" : "Reorder"}
            </Button>
          </div>
        )
      )}
    </>
  );
}
