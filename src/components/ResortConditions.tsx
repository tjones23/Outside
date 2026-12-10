"use client";

import dynamic from "next/dynamic";
import { formatDateTime, formatSnow } from "@/lib/format";
import {
  baseText,
  terrainCounts,
  type Difficulty,
  type Lift,
  type ResortConditions as Conditions,
  type Trail,
} from "@/lib/resort-conditions";
import { hasTrailMap } from "@/lib/trail-map";
import { FEED_POLICIES } from "@/lib/feed-policies";
import { usePoll } from "./providers/usePoll";
import { ErrorNote, Loading, SectionTitle } from "./ui/controls";


// MapLibre needs `window` and WebGL, and only resorts with a trail map load it.
const TrailMap = dynamic(() => import("./map/TrailMap"), {
  ssr: false,
  loading: () => <Loading>Loading the trail map…</Loading>,
});

/** Ski-map trail symbols; the colors are the signs', not the theme's. */
const SYMBOL: Record<Difficulty, { glyph: string; color?: string; label: string }> = {
  green: { glyph: "●", color: "#2f9e44", label: "Green" },
  blue: { glyph: "■", color: "#1c7ed6", label: "Blue" },
  "blue-black": { glyph: "■◆", label: "Blue-black" },
  black: { glyph: "◆", label: "Black" },
  "double-black": { glyph: "◆◆", label: "Double black" },
  park: { glyph: "▲", color: "#f08c00", label: "Terrain park" },
  other: { glyph: "○", label: "Other" },
};

const when = (ms: number) => formatDateTime(new Date(ms).toISOString());

function liftState(lift: Lift): { text: string; className: string } {
  switch (lift.status) {
    case "open": {
      const until = lift.hours?.split("–")[1];
      return {
        text: lift.waitMinutes ? `Open · ${lift.waitMinutes} min wait` : until ? `Open · until ${until}` : "Open",
        className: "font-medium text-text",
      };
    }
    case "hold":
      return { text: "On hold", className: "font-medium text-watch" };
    case "scheduled":
      return { text: lift.hours ? `Scheduled ${lift.hours}` : "Scheduled", className: "text-muted" };
    default:
      return { text: "Closed", className: "text-muted-dim" };
  }
}

function Stat({ label, value, strong = false }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className="rounded-xl border border-line bg-surface-2 px-3 py-2">
      <span className="block text-xs text-muted">{label}</span>
      <span className={`block tabular-nums ${strong ? "text-2xl font-semibold" : "text-xl font-semibold"}`}>{value}</span>
    </div>
  );
}

function TrailRow({ trail }: { trail: Trail }) {
  const s = SYMBOL[trail.difficulty];
  return (
    <li className="flex items-baseline gap-2 py-1">
      <span className="w-6 shrink-0 text-center text-xs" style={{ color: s.color }} title={s.label} aria-label={s.label}>
        {s.glyph}
      </span>
      <span className="min-w-0 flex-1 truncate">{trail.name}</span>
      {trail.groomed && <span className="shrink-0 text-xs text-muted">Groomed</span>}
    </li>
  );
}

const link = "underline underline-offset-2";

/** "4 / 20", or just "10" where the resort gives no total. */
const ofTotal = (open: number, total: number | null) => (total === null ? String(open) : `${open} / ${total}`);

/**
 * The resort's own word on its snow and terrain: base depth and new snow from
 * its snow report, and its lifts and open trails.
 */
export function ResortConditions({ resortId }: { resortId: string }) {
  const feed = usePoll<Conditions>(`/api/resort-conditions?id=${encodeURIComponent(resortId)}`, FEED_POLICIES.resortConditions, {
    whenHidden: false,
    refreshToken: 0,
  });
  const c = feed.data;

  if (!c) {
    if (feed.error) return <ErrorNote>{feed.error}</ErrorNote>;
    return <Loading>Reading the resort&rsquo;s snow report…</Loading>;
  }

  const snow = c.snow;
  const terrain = c.terrain;
  const counts = terrain ? terrainCounts(terrain) : null;
  const openTrails = terrain?.trails.filter((t) => t.open) ?? [];
  const areas = [...new Set(openTrails.map((t) => t.area))];
  // Not every resort reports every figure; leave out the ones it doesn't.
  const figures = snow
    ? (
        [
          ["24 hours", snow.day1In],
          ["48 hours", snow.day2In],
          ["Overnight", snow.overnightIn],
          ["7 days", snow.day7In],
          ["Season", snow.seasonIn],
        ] as const
      ).filter(([, v]) => v !== null)
    : [];

  return (
    <div className="mb-5 text-sm">
      <SectionTitle>Resort report</SectionTitle>
      {snow && snow.baseIn === null && figures.length === 0 ? (
        <p className="text-muted">No snow figures reported yet this season.</p>
      ) : snow ? (
        <>
          <div className="grid grid-cols-3 gap-2">
            <Stat label="Base" value={baseText(snow)} strong />
            {figures.map(([label, v]) => (
              <Stat key={label} label={label} value={formatSnow(v)} />
            ))}
          </div>
          <p className="mt-1.5 text-xs text-muted-dim">
            {snow.conditions && <span className="text-muted">{snow.conditions}</span>}
            {snow.conditions && snow.updatedAt !== null && " · "}
            {snow.updatedAt !== null && `Updated ${when(snow.updatedAt)}`}
          </p>
        </>
      ) : (
        <p className="text-muted">The snow report didn&rsquo;t load this time.</p>
      )}

      <SectionTitle>Lifts and trails</SectionTitle>
      {terrain && counts ? (
        <>
          <div className="grid grid-cols-2 gap-2">
            <Stat label="Lifts open" value={ofTotal(counts.liftsOpen, counts.lifts)} />
            {counts.trailsOpen !== null ? (
              <Stat label="Trails open" value={ofTotal(counts.trailsOpen, counts.trails)} />
            ) : (
              terrain.openPercent != null && <Stat label="Terrain open" value={`${terrain.openPercent}%`} />
            )}
          </div>

          {hasTrailMap(resortId) && terrain.trails.length > 0 && <TrailMap resortId={resortId} terrain={terrain} />}

          {/* Some resorts (Aspen) publish only how many lifts are open, not which. */}
          {terrain.lifts.length > 0 && (
            <details className="mt-2">
              <summary className="cursor-pointer py-1 text-xs text-muted hover:text-text">Every lift</summary>
              <ul className="divide-y divide-line-soft border-y border-line-soft">
                {terrain.lifts.map((lift, i) => {
                  const state = liftState(lift);
                  return (
                    <li key={`${i}:${lift.name}`} className="flex items-baseline gap-2 py-1.5">
                      <span className="min-w-0 flex-1 leading-tight">
                        <span className="block truncate">{lift.name}</span>
                        {lift.area && <span className="block text-xs text-muted-dim">{lift.area}</span>}
                      </span>
                      <span className={`shrink-0 text-right text-xs ${state.className}`}>{state.text}</span>
                    </li>
                  );
                })}
              </ul>
            </details>
          )}

          {terrain.trails.length > 0 && (
            <details className="mt-1">
              {/* No count here: a resort's headline count can group runs its list splits
                  (Aspen's upper and lower sections), and two numbers that disagree help no one. */}
              <summary className="cursor-pointer py-1 text-xs text-muted hover:text-text">Open trails</summary>
              {openTrails.length === 0 ? (
                <p className="py-1 text-muted">None open right now.</p>
              ) : (
                areas.map((area) => (
                  <div key={area} className="mt-1">
                    {area && <p className="text-xs font-medium text-muted">{area}</p>}
                    <ul>
                      {openTrails
                        .filter((t) => t.area === area)
                        .map((t, i) => (
                          <TrailRow key={`${i}:${t.name}`} trail={t} />
                        ))}
                    </ul>
                  </div>
                ))
              )}
            </details>
          )}
          {terrain.asOf !== null && <p className="mt-1.5 text-xs text-muted-dim">Lift status updated {when(terrain.asOf)}</p>}
        </>
      ) : (
        <p className="text-muted">Lift and trail status didn&rsquo;t load this time.</p>
      )}

      <p className="mt-2 text-xs text-muted-dim">
        From {c.name}&rsquo;s{" "}
        {c.terrainUrl === c.snowReportUrl ? (
          <a href={c.snowReportUrl} target="_blank" rel="noreferrer noopener" className={link}>
            mountain report
          </a>
        ) : (
          <>
            <a href={c.snowReportUrl} target="_blank" rel="noreferrer noopener" className={link}>
              snow report
            </a>{" "}
            and{" "}
            <a href={c.terrainUrl} target="_blank" rel="noreferrer noopener" className={link}>
              terrain status
            </a>
          </>
        )}
        .
      </p>
    </div>
  );
}
