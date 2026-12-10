"use client";

import { forecastGlyph, roundCoord, type CurrentWeather } from "@/lib/point-forecast";
import { usePoll } from "./providers/usePoll";
import { Spinner } from "./ui/controls";

const MINUTE = 60 * 1000;

/**
 * This hour's temperature and sky for a list row, from NWS's hourly
 * forecast — what a saved place that isn't for skiing shows where a ski
 * place shows its snow. Nothing when NWS has no forecast for the spot.
 */
export function CurrentWeatherTag({ lat, lon }: { lat: number; lon: number }) {
  // Rounded so a GPS fix that drifts a few meters keeps the same feed.
  const feed = usePoll<{ now: CurrentWeather | null }>(`/api/current-weather?lat=${roundCoord(lat)}&lon=${roundCoord(lon)}`, 15 * MINUTE, {
    whenHidden: false,
    refreshToken: 0,
  });

  if (!feed.data) {
    if (feed.error) return null;
    return (
      <span className="flex w-8 shrink-0 justify-end text-muted-dim" role="status" title="Loading current conditions">
        <Spinner className="h-4 w-4" />
        <span className="sr-only">Loading current conditions</span>
      </span>
    );
  }

  const now = feed.data.now;
  if (!now || (now.temperature === null && !now.short)) return null;
  const temp = now.temperature === null ? "—" : `${now.temperature}°`;
  return (
    <span
      className="flex max-w-[8.5rem] shrink-0 items-center gap-1.5 text-right leading-tight"
      title={`Now: ${now.short || "no wording"}, ${temp} (National Weather Service hourly forecast)`}
    >
      <span className="text-lg" aria-hidden="true">
        {forecastGlyph(now.short, now.isDaytime)}
      </span>
      <span className="min-w-0">
        <span className="block text-sm font-semibold tabular-nums">{temp}</span>
        <span className="block truncate text-[11px] text-muted-dim">{now.short || "now"}</span>
      </span>
    </span>
  );
}
