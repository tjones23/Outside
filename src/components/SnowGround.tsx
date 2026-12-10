"use client";

import { formatClock, formatInches, formatSnow } from "@/lib/format";
import { SNOTEL_RADIUS_MILES, type SnotelReport } from "@/lib/snotel";
import { FEED_POLICIES } from "@/lib/feed-policies";
import { usePoll } from "./providers/usePoll";
import { ErrorNote, Loading, SectionTitle } from "./ui/controls";


/** Where the depth comes from, in one line. */
function stationLine(report: SnotelReport): string {
  const parts = [
    `${report.station.elevationFt.toLocaleString()} ft`,
    report.miles < 0.5 ? "right here" : `${report.miles} mi away`,
  ];
  if (report.at !== null) parts.push(`as of ${formatClock(report.at)}`);
  if (report.sweIn !== null) parts.push(`${formatInches(report.sweIn, 1)} of water`);
  return parts.join(" · ");
}

/**
 * What's on the ground: the nearest SNOTEL station's measured depth and the
 * new snow it has measured lately. SNOTEL reports hourly, so a slow poll is
 * plenty.
 */
export function SnowGround({ lat, lon, elevationFt }: { lat: number; lon: number; elevationFt: number | null }) {
  const url = `/api/snow-ground?lat=${lat}&lon=${lon}${elevationFt !== null ? `&elev=${elevationFt}` : ""}`;
  const feed = usePoll<{ snotel: SnotelReport | null }>(url, FEED_POLICIES.snowGround, { whenHidden: false, refreshToken: 0 });

  if (!feed.data) {
    return (
      <>
        <SectionTitle>On the ground</SectionTitle>
        {feed.error ? <ErrorNote>{feed.error}</ErrorNote> : <Loading>Reading the nearest SNOTEL station…</Loading>}
      </>
    );
  }
  const snotel = feed.data.snotel;

  return (
    <div className="text-sm">
      <SectionTitle>On the ground</SectionTitle>
      {snotel ? (
        <>
          <div className="flex items-center gap-3 rounded-xl border border-line bg-surface-2 px-3 py-2">
            <span className="text-2xl font-semibold tabular-nums">
              {snotel.depthIn === null ? "—" : `${Math.round(snotel.depthIn)}″`}
            </span>
            <span className="min-w-0 leading-tight">
              <span className="block">Snow depth at {snotel.station.name}</span>
              <span className="block text-xs text-muted-dim">SNOTEL · {stationLine(snotel)}</span>
            </span>
          </div>
          {snotel.periods.some((p) => p.newIn !== null) && (
            <div className="mt-2 grid grid-cols-3 gap-2">
              {snotel.periods.map((p) => (
                <div key={p.label} className="rounded-xl border border-line-soft px-3 py-1.5">
                  <span className="block text-xs text-muted">New, {p.label.toLowerCase()}</span>
                  <span className="block font-semibold tabular-nums">{formatSnow(p.newIn)}</span>
                </div>
              ))}
            </div>
          )}
          <p className="mt-2 text-xs text-muted-dim">
            New snow is the station&rsquo;s depth gains, midnight to midnight; settling makes these run low after a big
            storm, and a station&rsquo;s spot can get more or less than the slopes.{" "}
            <a
              href={`https://wcc.sc.egov.usda.gov/nwcc/site?sitenum=${snotel.station.id.split(":")[0]}`}
              target="_blank"
              rel="noreferrer noopener"
              className="underline underline-offset-2"
            >
              Station data by USDA NRCS
            </a>
            .{feed.error && ` Couldn’t refresh: ${feed.error}`}
          </p>
        </>
      ) : (
        <p className="text-muted">
          No SNOTEL station within {SNOTEL_RADIUS_MILES} miles. SNOTEL covers the western mountains; check the
          resort&rsquo;s own report for its base.
        </p>
      )}
    </div>
  );
}
