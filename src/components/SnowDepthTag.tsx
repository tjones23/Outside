"use client";

import { formatDateTime } from "@/lib/format";
import { freshHighlight, freshLevel, freshName } from "@/lib/powder-day";
import { baseText, conditionsSite, type ResortConditions } from "@/lib/resort-conditions";
import { nearestStation, type SnotelDepth } from "@/lib/snotel";
import { FEED_POLICIES } from "@/lib/feed-policies";
import { usePoll } from "./providers/usePoll";
import { Spinner } from "./ui/controls";


function Tag({
  value,
  label,
  title,
  className = "",
  valueClassName = "",
}: {
  value: string;
  label: string;
  title: string;
  className?: string;
  valueClassName?: string;
}) {
  return (
    <span className={`shrink-0 text-right leading-tight ${className}`} title={title}>
      <span className={`block text-sm font-semibold tabular-nums ${valueClassName}`}>{value}</span>
      <span className="block text-[11px] text-muted-dim">{label}</span>
    </span>
  );
}

/**
 * Snow in the past 24 hours (the resort's report, or a SNOTEL station's when
 * the resort has none), lit the way the forecast lights a powder day: an
 * orange wash and edge at powder depth, a faint edge for a coating. Nothing
 * new reads dim, so the fresh ones stand out.
 */
function NewSnowTag({ inches, source }: { inches: number; source: string }) {
  const level = freshLevel(inches);
  const highlight = freshHighlight(level);
  return (
    <Tag
      value={`${Math.round(inches * 10) / 10}″`}
      label="24 hr"
      title={`${source} ${inches}″ of new snow in the past 24 hours${level ? ` (${freshName(level).toLowerCase()})` : ""}`}
      className={highlight ? `rounded py-0.5 pl-2 pr-1 ${highlight}` : "py-0.5 pr-1"}
      valueClassName={level === "powder" ? "text-powder" : inches === 0 ? "text-muted-dim" : ""}
    />
  );
}

/**
 * Depth for a list row: the resort's own reported base where we read one,
 * otherwise the nearest SNOTEL's depth, or nothing when there's no station near.
 */
export function SnowDepthTag({
  depths,
  lat,
  lon,
  elevationFt,
  resortId,
}: {
  /** `null` while the SNOTEL depths are still loading. */
  depths: SnotelDepth[] | null;
  lat: number;
  lon: number;
  elevationFt: number | null;
  /** Set for a ski resort, so its own snow report can be used. */
  resortId?: string;
}) {
  const site = resortId ? conditionsSite(resortId) : null;
  // Same URL as the place sheet's panel, so both share one server cache entry.
  const feed = usePoll<ResortConditions>(
    site ? `/api/resort-conditions?id=${encodeURIComponent(site.resortId)}` : null,
    FEED_POLICIES.resortConditions,
    { whenHidden: false, refreshToken: 0 },
  );

  const snow = feed.data?.snow;
  if (site && snow && snow.baseIn !== null) {
    const when = snow.updatedAt !== null ? `, updated ${formatDateTime(new Date(snow.updatedAt).toISOString())}` : "";
    const base = <Tag value={baseText(snow)} label="base" title={`Base depth from ${site.name}'s snow report${when}`} />;
    if (snow.day1In === null) return base;
    return (
      <span className="flex shrink-0 items-center gap-2">
        <NewSnowTag inches={snow.day1In} source={`${site.name} reports`} />
        {base}
      </span>
    );
  }
  // Spin in the spot while the resort's report (or SNOTEL) loads, rather than flashing SNOTEL's number first.
  if ((site && !feed.data && !feed.error) || depths === null) {
    return (
      <span className="flex w-8 shrink-0 justify-end text-muted-dim" role="status" title="Loading snow depth">
        <Spinner className="h-4 w-4" />
        <span className="sr-only">Loading snow depth</span>
      </span>
    );
  }

  const near = nearestStation(depths, lat, lon, elevationFt);
  if (!near) return null;
  const { station, miles } = near;
  const where = `${station.name} SNOTEL, ${station.elevationFt.toLocaleString()} ft, ${miles.toFixed(1)} mi away`;
  const depth = <Tag value={`${Math.round(station.depthIn)}″`} label="depth" title={`Snow depth at ${where}`} />;
  // `?? null`: a cached depths list from before stations carried this has no field.
  const newIn = station.newIn24 ?? null;
  if (newIn === null) return depth;
  return (
    <span className="flex shrink-0 items-center gap-2">
      <NewSnowTag inches={newIn} source={`${where}, measured`} />
      {depth}
    </span>
  );
}
