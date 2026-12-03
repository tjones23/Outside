import type { BlendHour } from "./types";

/**
 * How hard an hour of the blend snows or rains, and when it's a blizzard:
 * the rules the hour-by-hour chart draws and reads out, kept here so the
 * bars, the readout and the screen-reader table agree.
 */

export type PrecipTier = "light" | "moderate" | "heavy";
export type PrecipPhase = "snow" | "mix" | "rain";

/** Less than this in an hour, inches of snow or of water, counts as dry. */
export const TRACE_IN = 0.01;

/** Snowfall rates, inches of snow an hour: moderate from half an inch, heavy from an inch. */
export const SNOW_TIERS = { moderate: 0.5, heavy: 1 } as const;
/** Rainfall rates, inches of water an hour (the NWS's): moderate from a tenth, heavy from three tenths. */
export const RAIN_TIERS = { moderate: 0.1, heavy: 0.3 } as const;

function tier(inches: number, cuts: { moderate: number; heavy: number }): PrecipTier | null {
  if (inches < TRACE_IN) return null;
  if (inches >= cuts.heavy) return "heavy";
  return inches >= cuts.moderate ? "moderate" : "light";
}

export const snowTier = (snowIn: number) => tier(snowIn, SNOW_TIERS);
export const rainTier = (rainIn: number) => tier(rainIn, RAIN_TIERS);

/** Snow, a mix of snow and rain or ice, rain alone, or null when dry. */
export function hourPhase(h: Pick<BlendHour, "snowIn" | "rainIn" | "kind">): PrecipPhase | null {
  if (h.snowIn >= TRACE_IN) return h.kind === "mix" ? "mix" : "snow";
  return h.rainIn >= TRACE_IN ? "rain" : null;
}

/** An hour's tier: by its snow when any falls, else by its rain. */
export function hourTier(h: Pick<BlendHour, "snowIn" | "rainIn" | "kind">): PrecipTier | null {
  return h.snowIn >= TRACE_IN ? snowTier(h.snowIn) : rainTier(h.rainIn);
}

/**
 * Blizzard: the NWS asks for sustained wind or frequent gusts of 35 mph or
 * more, a quarter mile's visibility or less in falling or blowing snow, for
 * three hours or more. The models give no visibility a blend can trust, so
 * it stands in as snow actually falling; "frequent gusts" as gusts of 35 on
 * a sustained wind of 25 or more, since one 35 mph gust an hour is common on
 * an ordinary windy day.
 */
export const BLIZZARD_WIND_MPH = 35;
export const BLIZZARD_GUSTY_WIND_MPH = 25;
export const BLIZZARD_SNOW_IN = 0.1;
export const BLIZZARD_HOURS = 3;

export function blizzardWind(h: Pick<BlendHour, "windMph" | "gustMph">): boolean {
  const wind = h.windMph ?? 0;
  return wind >= BLIZZARD_WIND_MPH || (wind >= BLIZZARD_GUSTY_WIND_MPH && (h.gustMph ?? 0) >= BLIZZARD_WIND_MPH);
}

/** Which hours are a blizzard: snow (not a mix) in blizzard wind, three or more hours running. */
export function blizzardHours(hours: Pick<BlendHour, "snowIn" | "rainIn" | "kind" | "windMph" | "gustMph">[]): boolean[] {
  const out = hours.map(() => false);
  let start = 0;
  const qualifies = (h: (typeof hours)[number]) => hourPhase(h) === "snow" && h.snowIn >= BLIZZARD_SNOW_IN && blizzardWind(h);
  for (let i = 0; i <= hours.length; i++) {
    if (i < hours.length && qualifies(hours[i])) continue;
    if (i - start >= BLIZZARD_HOURS) out.fill(true, start, i);
    start = i + 1;
  }
  return out;
}

/** How windy an hour is for the chart's wind strip: 0 calm, then breezy, windy and blizzard-strength. */
export function windLevel(h: Pick<BlendHour, "windMph" | "gustMph">): 0 | 1 | 2 | 3 {
  if (blizzardWind(h)) return 3;
  const strongest = Math.max(h.windMph ?? 0, (h.gustMph ?? 0) * 0.7);
  if (strongest >= 25) return 2;
  return strongest >= 15 ? 1 : 0;
}
