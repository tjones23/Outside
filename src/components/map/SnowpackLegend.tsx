"use client";

import { useLegendOpen } from "@/lib/client-store";
import { MIN_MEDIAN_IN, NO_MEDIAN, SNOWPACK_BANDS, type SnowpackData } from "@/lib/snowpack";
import { stateName } from "@/lib/us-states";
import { snowflakePath } from "./icons";

const FLAKE = snowflakePath(8, 8, 6.5);

/** A legend swatch: the map's snowflake, in a band's color. */
function Flake({ color }: { color: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 16 16" className="h-4 w-4 shrink-0">
      <path d={FLAKE} fill="none" stroke="rgb(0 0 0 / 0.55)" strokeWidth="3" strokeLinecap="round" />
      <path d={FLAKE} fill="none" stroke={color} strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  );
}

/** NRCS's snowpack bands, and the West-wide median of the stations' shares. */
export function SnowpackLegend({ data }: { data: SnowpackData | null }) {
  const { open, toggle } = useLegendOpen("snowpack", false);
  const pcts = (data?.stations ?? []).flatMap((s) => (s.pctMedian === null ? [] : [s.pctMedian])).sort((a, b) => a - b);
  const typical = pcts.length > 0 ? pcts[pcts.length >> 1] : null;
  const missing = data?.missing ?? [];
  return (
    <div className="max-w-xs rounded-xl border border-line bg-ink/85 px-3 py-2 text-xs shadow-lg backdrop-blur-md">
      <button
        type="button"
        onClick={toggle}
        aria-expanded={open}
        className="flex w-full items-center gap-2 font-medium text-text"
      >
        <Flake color="#60a5fa" />
        Snowpack
        {typical !== null && <span className="font-normal text-muted-dim">typical station {typical}% of median</span>}
        <span className="ml-auto text-muted-dim">{open ? "▾" : "▸"}</span>
      </button>
      {missing.length > 0 && (
        <p className="mt-1 text-danger">
          {missing.map(stateName).join(", ")} didn&apos;t load from SNOTEL — trying again in a few minutes.
        </p>
      )}
      {open && (
        <ul className="mt-1.5 space-y-1">
          <li className="text-muted">Snow water as a share of the 1991–2020 median for today:</li>
          {[...SNOWPACK_BANDS].reverse().map((b) => (
            <li key={b.band} className="flex items-center gap-2 text-muted">
              <Flake color={b.color} />
              {b.label}
            </li>
          ))}
          <li className="flex items-center gap-2 text-muted">
            <Flake color={NO_MEDIAN.color} />
            Water in inches — no median, or under {MIN_MEDIAN_IN}″
          </li>
          <li className="pt-1 text-muted-dim">
            USDA NRCS SNOTEL, yesterday&apos;s midnight reading. Early in the season small amounts swing the percentage a lot.
          </li>
        </ul>
      )}
    </div>
  );
}
