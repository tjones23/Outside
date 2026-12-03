"use client";

import { useLegendOpen } from "@/lib/client-store";
import type { RoadLevel, RoadMapData } from "@/lib/roads";
import { ROAD_COLORS, ROAD_LEVEL_LABEL, ROADWORK_COLOR } from "./roads";

const ORDER: RoadLevel[] = ["clear", "caution", "traction", "chains", "closed"];

/** What the road colors and dots mean — and when there's nothing to show, why. */
export function RoadsLegend({ data }: { data: RoadMapData | null }) {
  const { open, toggle } = useLegendOpen("roads", false);
  const off = data !== null && !data.enabled;
  return (
    <div className="max-w-xs rounded-xl border border-line bg-ink/85 px-3 py-2 text-xs shadow-lg backdrop-blur-md">
      <button
        type="button"
        onClick={toggle}
        aria-expanded={open}
        className="flex w-full items-center gap-2 font-medium text-text"
      >
        Colorado roads
        {off && <span className="font-normal text-muted-dim">not set up</span>}
        <span className="ml-auto text-muted-dim">{open ? "▾" : "▸"}</span>
      </button>
      {open &&
        (off ? (
          <p className="mt-1.5 text-muted">
            This server has no COtrip key, so there are no road conditions to show. See <code>COTRIP_API_KEY</code> in the README.
          </p>
        ) : (
          <ul className="mt-1.5 space-y-1">
            {ORDER.map((level) => (
              <li key={level} className="flex items-center gap-2 text-muted">
                <span aria-hidden="true" className="h-1.5 w-4 shrink-0 rounded-full" style={{ background: ROAD_COLORS[level] }} />
                {ROAD_LEVEL_LABEL[level]}
              </li>
            ))}
            <li className="flex items-center gap-2 text-muted">
              <span aria-hidden="true" className="flex w-4 shrink-0 -space-x-1">
                {[ROAD_COLORS.closed, ROAD_COLORS.caution, ROADWORK_COLOR].map((c) => (
                  <span key={c} className="h-2.5 w-2.5 rounded-full border border-white" style={{ background: c }} />
                ))}
              </span>
              Closure, incident or roadwork, colored like the roads (gray for roadwork) — tap for CDOT&apos;s note
            </li>
            <li className="flex items-center gap-2 text-muted">
              <span aria-hidden="true" className="h-2.5 w-2.5 shrink-0 rounded-full border-2 bg-white" style={{ borderColor: ROAD_COLORS.closed }} />
              Closure starting within a day
            </li>
            <li className="pt-1 text-muted-dim">
              CDOT COtrip: plow drivers&apos; reports and posted laws. State highways only.
              {data && data.missing.length > 0 && " Some feeds didn't load just now."}
            </li>
          </ul>
        ))}
    </div>
  );
}
