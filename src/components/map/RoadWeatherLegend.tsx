"use client";

import { useLegendOpen } from "@/lib/client-store";
import type { SurfaceKind } from "@/lib/road-weather";
import { PLOW_COLOR, SURFACE_COLORS } from "./icons";

const SURFACES: [SurfaceKind, string][] = [
  ["dry", "Dry"],
  ["wet", "Wet or damp"],
  ["snow", "Snow"],
  ["ice", "Ice or frost"],
  ["unknown", "No pavement reading"],
];

/**
 * What the station pills and plow arrows mean. `off` when the server has no
 * COtrip key; `plowCount` says how many are out, which on a dry day is few.
 */
export function RoadWeatherLegend({
  stations,
  plows,
  off,
  plowCount,
}: {
  stations: boolean;
  plows: boolean;
  off: boolean;
  plowCount: number | null;
}) {
  const { open, toggle } = useLegendOpen("roadWeather", false);
  const title = stations && plows ? "Road weather & plows" : stations ? "Road weather" : "Snowplows";
  return (
    <div className="max-w-xs rounded-xl border border-line bg-ink/85 px-3 py-2 text-xs shadow-lg backdrop-blur-md">
      <button
        type="button"
        onClick={toggle}
        aria-expanded={open}
        className="flex w-full items-center gap-2 font-medium text-text"
      >
        {title}
        {off ? (
          <span className="font-normal text-muted-dim">not set up</span>
        ) : (
          plows && plowCount !== null && <span className="font-normal text-muted-dim">{plowCount === 1 ? "1 plow out" : `${plowCount} plows out`}</span>
        )}
        <span className="ml-auto text-muted-dim">{open ? "▾" : "▸"}</span>
      </button>
      {open &&
        (off ? (
          <p className="mt-1.5 text-muted">
            This server has no COtrip key, so there&apos;s no CDOT data to show. See <code>COTRIP_API_KEY</code> in the README.
          </p>
        ) : (
          <ul className="mt-1.5 space-y-1">
            {stations && (
              <>
                <li className="text-muted">
                  Air temperature (°p: the pavement&apos;s, where there&apos;s no air sensor), on the pavement&apos;s state:
                </li>
                {SURFACES.map(([kind, label]) => (
                  <li key={kind} className="flex items-center gap-2 text-muted">
                    <span aria-hidden="true" className="h-3 w-5 shrink-0 rounded-full" style={{ background: SURFACE_COLORS[kind].fill }} />
                    {label}
                  </li>
                ))}
              </>
            )}
            {plows && (
              <li className="flex items-center gap-2 text-muted">
                <svg aria-hidden="true" viewBox="0 0 22 22" className="h-3.5 w-5 shrink-0">
                  <path d="M11 2 L18 19 L11 15 L4 19 Z" fill={PLOW_COLOR} stroke="#fff" strokeWidth="1.5" strokeLinejoin="round" />
                </svg>
                Snowplow driving, pointing the way it&apos;s headed
              </li>
            )}
            <li className="pt-1 text-muted-dim">
              CDOT COtrip. {stations && "Stations silent for 3 hours are left off. "}
              {plows && "Parked plows are left off."}
            </li>
          </ul>
        ))}
    </div>
  );
}
