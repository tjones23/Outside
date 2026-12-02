"use client";

import { formatDateTime } from "@/lib/format";
import { baseText, conditionsSite, type ResortConditions } from "@/lib/resort-conditions";
import { nearestStation, type SnotelDepth } from "@/lib/snotel";
import { usePoll } from "./providers/usePoll";
import { Spinner } from "./ui/controls";

const MINUTE = 60 * 1000;

function Tag({ value, label, title }: { value: string; label: string; title: string }) {
  return (
    <span className="shrink-0 text-right leading-tight" title={title}>
      <span className="block text-sm font-semibold tabular-nums">{value}</span>
      <span className="block text-[11px] text-muted-dim">{label}</span>
    </span>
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
    10 * MINUTE,
    { whenHidden: false, refreshToken: 0 },
  );

  const snow = feed.data?.snow;
  if (site && snow && snow.baseIn !== null) {
    const when = snow.updatedAt !== null ? `, updated ${formatDateTime(new Date(snow.updatedAt).toISOString())}` : "";
    return <Tag value={baseText(snow)} label="base" title={`Base depth from ${site.name}'s snow report${when}`} />;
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
  return (
    <Tag
      value={`${Math.round(station.depthIn)}″`}
      label="depth"
      title={`Snow depth at ${station.name} SNOTEL, ${station.elevationFt.toLocaleString()} ft, ${miles.toFixed(1)} mi away`}
    />
  );
}
