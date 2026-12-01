"use client";

import { formatDateTime, formatSnow } from "@/lib/format";
import {
  terrainCounts,
  type Difficulty,
  type Lift,
  type ResortConditions as Conditions,
  type Trail,
} from "@/lib/resort-conditions";
import { usePoll } from "./providers/usePoll";
import { ErrorNote, SectionTitle } from "./ui/controls";

const MINUTE = 60 * 1000;

/** Ski-map trail symbols; the colors are the signs', not the theme's. */
const SYMBOL: Record<Difficulty, { glyph: string; color?: string; label: string }> = {
  green: { glyph: "●", color: "#2f9e44", label: "Green" },
  blue: { glyph: "■", color: "#1c7ed6", label: "Blue" },
  black: { glyph: "◆", label: "Black" },
  "double-black": { glyph: "◆◆", label: "Double black" },
  park: { glyph: "▲", color: "#f08c00", label: "Terrain park" },
  other: { glyph: "○", label: "Other" },
};

/** "16:00" → "4:00 PM", in the viewer's style. */
function clock(hhmm: string | null): string | null {
  const m = hhmm && /^(\d{1,2}):(\d{2})$/.exec(hhmm);
  if (!m) return hhmm;
  return new Date(2000, 0, 1, Number(m[1]), Number(m[2])).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

function liftState(lift: Lift): { text: string; className: string } {
  const hours = lift.opens && lift.closes ? `${clock(lift.opens)}–${clock(lift.closes)}` : null;
  switch (lift.status) {
    case "open":
      return {
        text: lift.waitMinutes ? `Open · ${lift.waitMinutes} min wait` : hours ? `Open · until ${clock(lift.closes)}` : "Open",
        className: "font-medium text-text",
      };
    case "hold":
      return { text: "On hold", className: "font-medium text-watch" };
    case "scheduled":
      return { text: hours ? `Scheduled ${hours}` : "Scheduled", className: "text-muted" };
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

/**
 * The resort's own word on its snow and terrain: base depth and new snow from
 * its snow report, and every lift and open trail from its terrain page.
 */
export function ResortConditions({ resortId }: { resortId: string }) {
  const feed = usePoll<Conditions>(`/api/resort-conditions?id=${encodeURIComponent(resortId)}`, 10 * MINUTE, {
    whenHidden: false,
    refreshToken: 0,
  });
  const c = feed.data;

  if (!c) {
    if (feed.error) return <ErrorNote>{feed.error}</ErrorNote>;
    return <p className="py-3 text-sm text-muted-dim">Reading the resort&rsquo;s snow report…</p>;
  }

  const snow = c.snow;
  const terrain = c.terrain;
  const counts = terrain ? terrainCounts(terrain) : null;
  const openTrails = terrain?.trails.filter((t) => t.open) ?? [];
  const areas = [...new Set(openTrails.map((t) => t.area))];

  return (
    <div className="mb-5 text-sm">
      <SectionTitle>Resort report</SectionTitle>
      {snow ? (
        <>
          <div className="grid grid-cols-3 gap-2">
            <Stat label="Base" value={formatSnow(snow.baseIn)} strong />
            <Stat label="24 hours" value={formatSnow(snow.day1In)} />
            <Stat label="48 hours" value={formatSnow(snow.day2In)} />
            <Stat label="Overnight" value={formatSnow(snow.overnightIn)} />
            <Stat label="7 days" value={formatSnow(snow.day7In)} />
            <Stat label="Season" value={formatSnow(snow.seasonIn)} />
          </div>
          <p className="mt-1.5 text-xs text-muted-dim">
            {snow.conditions && <span className="text-muted">{snow.conditions}</span>}
            {snow.conditions && " · "}
            {snow.updatedAt !== null ? `Updated ${formatDateTime(new Date(snow.updatedAt).toISOString())}` : (snow.updatedText ?? "")}
          </p>
        </>
      ) : (
        <p className="text-muted">The snow report didn&rsquo;t load this time.</p>
      )}

      <SectionTitle>Lifts and trails</SectionTitle>
      {terrain && counts ? (
        <>
          <div className="grid grid-cols-2 gap-2">
            <Stat label="Lifts open" value={`${counts.liftsOpen} / ${counts.lifts}`} />
            <Stat label="Trails open" value={`${counts.trailsOpen} / ${counts.trails}`} />
          </div>

          <details className="mt-2">
            <summary className="cursor-pointer py-1 text-xs text-muted hover:text-text">Every lift</summary>
            <ul className="divide-y divide-line-soft border-y border-line-soft">
              {terrain.lifts.map((lift) => {
                const state = liftState(lift);
                return (
                  <li key={`${lift.area}:${lift.name}`} className="flex items-baseline gap-2 py-1.5">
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

          <details className="mt-1">
            <summary className="cursor-pointer py-1 text-xs text-muted hover:text-text">
              Open trails{openTrails.length > 0 ? ` (${openTrails.length})` : ""}
            </summary>
            {openTrails.length === 0 ? (
              <p className="py-1 text-muted">None open right now.</p>
            ) : (
              areas.map((area) => (
                <div key={area} className="mt-1">
                  <p className="text-xs font-medium text-muted">{area}</p>
                  <ul>
                    {openTrails
                      .filter((t) => t.area === area)
                      .map((t) => (
                        <TrailRow key={t.name} trail={t} />
                      ))}
                  </ul>
                </div>
              ))
            )}
          </details>
          {terrain.asOf !== null && (
            <p className="mt-1.5 text-xs text-muted-dim">Lift status as of {formatDateTime(new Date(terrain.asOf).toISOString())}</p>
          )}
        </>
      ) : (
        <p className="text-muted">Lift and trail status didn&rsquo;t load this time.</p>
      )}

      <p className="mt-2 text-xs text-muted-dim">
        From {c.name}&rsquo;s{" "}
        <a href={c.snowReportUrl} target="_blank" rel="noreferrer noopener" className="underline underline-offset-2">
          snow report
        </a>{" "}
        and{" "}
        <a href={c.terrainUrl} target="_blank" rel="noreferrer noopener" className="underline underline-offset-2">
          terrain status
        </a>
        .
      </p>
    </div>
  );
}
