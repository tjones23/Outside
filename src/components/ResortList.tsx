"use client";

import { useMemo, useState } from "react";
import { useResortPrefs } from "@/lib/client-store";
import { formatMiles } from "@/lib/format";
import {
  midFt,
  moveInOrder,
  moveTo,
  PASS_LABEL,
  queryResorts,
  SKI_PASSES,
  stateAt,
  type Resort,
  type ResortSort,
} from "@/lib/resorts";
import type { ResortRoads } from "@/lib/roads";
import { SNOTEL_RADIUS_MILES, type SnotelDepth } from "@/lib/snotel";
import type { LatLng } from "@/lib/types";
import { stateName } from "@/lib/us-states";
import { PassBadge } from "./PassBadge";
import { RoadLine } from "./ResortRoads";
import { SnowDepthTag } from "./SnowDepthTag";
import type { LocationState } from "./providers/LocationProvider";
import type { ResortData } from "./providers/useResortData";
import { Button, Chip, EmptyState, ErrorNote, Loading, Segmented } from "./ui/controls";
import { DRAG_HANDLE_CLASS, useDragReorder } from "./useDragReorder";

/**
 * The ski resorts in the state you're in (or one you pick), nearest first or
 * in your own order, filtered by name and pass. Starring one adds it to
 * favorites.
 */
export function ResortList({
  data,
  here,
  location,
  depths,
  depthsError,
  roads,
  favorites,
  onOpen,
  onToggleFavorite,
}: {
  data: ResortData | null | undefined;
  here: LatLng | null;
  location: LocationState;
  depths: SnotelDepth[] | null;
  depthsError: string | null;
  /** Colorado resorts' drives by resort id; empty without COtrip. */
  roads: Record<string, ResortRoads>;
  /** Saved place id by resort id. */
  favorites: Map<string, string>;
  onOpen: (resortId: string) => void;
  onToggleFavorite: (resort: Resort) => void;
}) {
  const { prefs, update, setOrder } = useResortPrefs();
  const [search, setSearch] = useState("");
  const [reordering, setReordering] = useState(false);

  const hereState = useMemo(() => (data && here ? stateAt(data.states, here) : null), [data, here]);
  const state = prefs.state ?? hereState;
  const statesWithResorts = useMemo(
    () =>
      [...new Set((data?.resorts ?? []).flatMap((r) => r.states))].sort((a, b) => stateName(a).localeCompare(stateName(b))),
    [data],
  );

  const favoritesOnly = prefs.favoritesOnly && !reordering;
  const rows = useMemo(
    () =>
      data && state
        ? queryResorts(data.resorts, {
            state,
            // Reordering works on the whole list, so nothing hidden is left out of place.
            search: reordering ? "" : search,
            passes: reordering ? [] : prefs.passes,
            sort: prefs.sort,
            order: prefs.order[state] ?? [],
            from: here,
            only: favoritesOnly ? new Set(favorites.keys()) : null,
          })
        : [],
    [data, state, search, prefs, here, reordering, favoritesOnly, favorites],
  );

  // The order is saved as the whole list as shown, so it sticks from then on.
  const ids = rows.map((r) => r.resort.id);
  const { rowProps, handleProps } = useDragReorder(
    ids,
    (id, index) => state && setOrder(state, moveTo(ids, ids.indexOf(id), index)),
    (id, delta) => state && setOrder(state, moveInOrder(ids, id, delta)),
  );

  if (data === undefined) return <Loading>Loading resorts…</Loading>;
  if (data === null) return <ErrorNote>Couldn&rsquo;t load the resort list. Try reloading the page.</ErrorNote>;

  const togglePass = (pass: (typeof SKI_PASSES)[number]) =>
    update({ passes: prefs.passes.includes(pass) ? prefs.passes.filter((p) => p !== pass) : [...prefs.passes, pass] });

  return (
    <>
      <div className="mb-3 space-y-2">
        <div className="flex flex-wrap gap-2">
          <label className="sr-only" htmlFor="resort-state">
            State
          </label>
          <select
            id="resort-state"
            value={prefs.state ?? ""}
            onChange={(e) => {
              setReordering(false);
              update({ state: e.target.value || null });
            }}
            className="rounded-full border border-line bg-surface-2 px-3 py-2 text-sm text-text focus:border-accent/60 focus:outline-none"
          >
            <option value="">{hereState ? `Where I am (${stateName(hereState)})` : "Where I am"}</option>
            {statesWithResorts.map((code) => (
              <option key={code} value={code}>
                {stateName(code)}
              </option>
            ))}
          </select>
          <label className="sr-only" htmlFor="resort-search">
            Find a resort
          </label>
          <input
            id="resort-search"
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            disabled={reordering}
            placeholder="Find a resort"
            className="min-w-0 flex-1 rounded-full border border-line bg-surface-2 px-4 py-2 text-sm text-text placeholder:text-muted-dim focus:border-accent/60 focus:outline-none disabled:opacity-50"
          />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Chip
            on={prefs.favoritesOnly}
            onClick={() => update({ favoritesOnly: !prefs.favoritesOnly })}
            title="Only your favorite resorts"
          >
            <span aria-hidden="true">{prefs.favoritesOnly ? "★" : "☆"}</span>
            Favorites
          </Chip>
          {SKI_PASSES.map((pass) => (
            <Chip key={pass} on={prefs.passes.includes(pass)} onClick={() => togglePass(pass)}>
              {PASS_LABEL[pass]}
            </Chip>
          ))}
          <div className="ml-auto w-48">
            <Segmented<ResortSort>
              label="Sort resorts"
              value={prefs.sort}
              onChange={(sort) => {
                setReordering(false);
                update({ sort });
              }}
              options={[
                { value: "distance", label: "Nearest" },
                { value: "custom", label: "My order" },
              ]}
            />
          </div>
        </div>
      </div>

      {!state ? (
        <EmptyState title="Which state?">
          <p>Share your location to list the resorts in your state, or pick one above.</p>
          {location.available && (
            <div className="mt-3">
              <Button onClick={() => void location.request()} disabled={location.busy}>
                {location.busy ? "Locating…" : "Use my location"}
              </Button>
            </div>
          )}
          {location.error && <p className="mt-2 text-xs text-danger">{location.error}</p>}
        </EmptyState>
      ) : rows.length === 0 ? (
        favoritesOnly && !search && prefs.passes.length === 0 ? (
          <EmptyState title="No favorites here">
            None of your favorite resorts are in {stateName(state)}. Turn Favorites off and tap ☆ on a resort to add it.
          </EmptyState>
        ) : (
          <EmptyState title="No resorts match">
            {search || prefs.passes.length > 0 || favoritesOnly
              ? "Try another name, or turn a filter off."
              : `No lift-served ski areas in ${stateName(state)}.`}
          </EmptyState>
        )
      ) : (
        <>
          {prefs.sort === "distance" && !here && (
            <p className="mb-2 text-xs text-muted-dim">A to Z — share your location to sort nearest first.</p>
          )}
          <ul className="divide-y divide-line-soft overflow-hidden rounded-2xl border border-line bg-surface">
            {rows.map(({ resort, miles }, i) => {
              const starred = favorites.has(resort.id);
              return (
                <li key={resort.id} {...rowProps(resort.id, i, reordering)}>
                  <div className="flex items-center">
                    <button
                      type="button"
                      onClick={() => onToggleFavorite(resort)}
                      aria-pressed={starred}
                      aria-label={starred ? `Remove ${resort.name} from favorites` : `Add ${resort.name} to favorites`}
                      className={`shrink-0 py-3 pl-4 pr-1 text-lg leading-none ${starred ? "text-accent" : "text-muted-dim hover:text-text"}`}
                    >
                      {starred ? "★" : "☆"}
                    </button>
                    <ResortRowBody
                      resort={resort}
                      miles={miles}
                      depths={depths}
                      roads={roads[resort.id]}
                      reordering={reordering}
                      onOpen={() => onOpen(resort.id)}
                    />
                    {reordering && (
                      <button {...handleProps(resort.id, resort.name, i)} className={`mr-1 ${DRAG_HANDLE_CLASS}`}>
                        <span aria-hidden="true">⠿</span>
                      </button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
          {prefs.sort === "custom" && (
            <div className="mt-3 flex justify-end gap-2">
              {reordering && (prefs.order[state]?.length ?? 0) > 0 && (
                <Button variant="ghost" onClick={() => setOrder(state, [])} className="px-3 py-1">
                  Reset to nearest
                </Button>
              )}
              <Button variant="ghost" onClick={() => setReordering((r) => !r)} className="px-3 py-1">
                {reordering ? "Done" : "Reorder"}
              </Button>
            </div>
          )}
        </>
      )}

      <p className="mt-4 text-xs text-muted-dim">
        Lift-served ski areas from{" "}
        <a href="https://openskimap.org/" target="_blank" rel="noreferrer noopener" className="underline underline-offset-2">
          OpenSkiMap
        </a>{" "}
        (© OpenStreetMap contributors). Epic and Ikon as listed for {data.season}, Ikon&rsquo;s bonus mountains
        included; check the pass for days and blackouts. &ldquo;Base&rdquo; is the resort&rsquo;s own reported base,
        for the resorts whose reports Outside reads; &ldquo;depth&rdquo; is measured at the nearest USDA SNOTEL station
        within {SNOTEL_RADIUS_MILES} miles.
        {depthsError && ` Snow depths couldn’t load: ${depthsError}`}
      </p>
    </>
  );
}

function ResortRowBody({
  resort,
  miles,
  depths,
  roads,
  reordering,
  onOpen,
}: {
  resort: Resort;
  miles: number | null;
  depths: SnotelDepth[] | null;
  roads: ResortRoads | undefined;
  reordering: boolean;
  onOpen: () => void;
}) {
  const content = (
    <>
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-2">
          <span className="truncate font-medium">{resort.name}</span>
          <PassBadge pass={resort.pass} />
        </span>
        <span className="block text-sm text-muted-dim">
          {[
            miles !== null ? formatMiles(miles) : null,
            resort.topFt !== null ? `top ${resort.topFt.toLocaleString()} ft` : null,
          ]
            .filter(Boolean)
            .join(" · ") || " "}
        </span>
        <RoadLine roads={roads} />
      </span>
      <SnowDepthTag depths={depths} lat={resort.lat} lon={resort.lon} elevationFt={midFt(resort)} resortId={resort.id} />
    </>
  );
  if (reordering) return <div className="flex min-w-0 flex-1 items-center gap-3 py-3 pl-2 pr-1">{content}</div>;
  return (
    <button type="button" onClick={onOpen} className="flex min-w-0 flex-1 items-center gap-3 py-3 pl-2 pr-4 text-left hover:bg-surface-2">
      {content}
      <span className="text-muted-dim" aria-hidden="true">
        ›
      </span>
    </button>
  );
}
