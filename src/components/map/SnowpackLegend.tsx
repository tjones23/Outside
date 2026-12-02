"use client";

import { useState } from "react";
import { MIN_MEDIAN_IN, NO_MEDIAN, SNOWPACK_BANDS, type SnowpackData } from "@/lib/snowpack";
import { stateName } from "@/lib/us-states";

/** NRCS's snowpack bands, and the West-wide median of the stations' shares. */
export function SnowpackLegend({ data }: { data: SnowpackData | null }) {
  const [open, setOpen] = useState(false);
  const pcts = (data?.stations ?? []).flatMap((s) => (s.pctMedian === null ? [] : [s.pctMedian])).sort((a, b) => a - b);
  const typical = pcts.length > 0 ? pcts[pcts.length >> 1] : null;
  const missing = data?.missing ?? [];
  return (
    <div className="max-w-xs rounded-xl border border-line bg-ink/85 px-3 py-2 text-xs shadow-lg backdrop-blur-md">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="flex w-full items-center gap-2 font-medium text-text"
      >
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
              <span aria-hidden="true" className="h-2.5 w-3.5 shrink-0 rounded-sm" style={{ background: b.color }} />
              {b.label}
            </li>
          ))}
          <li className="flex items-center gap-2 text-muted">
            <span aria-hidden="true" className="h-2.5 w-3.5 shrink-0 rounded-sm" style={{ background: NO_MEDIAN.color }} />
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
