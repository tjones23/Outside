import type { RadarFrame } from "./types";

/**
 * Rain-and-snow radar: what the browser needs to know about it.
 *
 * The frames are drawn by this server from NOAA's MRMS (Multi-Radar
 * Multi-Sensor) mosaic — see `mrms.ts` for how, and `sources/mrms-store.ts`
 * for when. This file has only the shared constants, so the map and legend
 * can use them without pulling in the decoder.
 */

export const PRECIP_TYPE_ATTRIBUTION = "NOAA MRMS";
export const PRECIP_TYPE_ATTRIBUTION_HTML = '<a href="https://www.nssl.noaa.gov/projects/mrms/">NOAA MRMS</a>';

/**
 * One frame every four minutes. MRMS publishes every two, on even minutes,
 * so this must be a multiple of 120 s; four keeps storms moving in small
 * steps without doubling the drawing (and the map's memory) again.
 */
export const PRECIP_TYPE_STEP_SECONDS = 240;
/** The loop: the last hour. */
export const PRECIP_TYPE_FRAMES = 16;

/**
 * Tiles are drawn for zooms 3–9. MRMS's ~1 km grid is about zoom 7's pixel
 * size, but tiles blend between cells rather than copying them, so drawing
 * deeper keeps edges smooth where the map zooms to a place (9); past that,
 * zoom-9 tiles are stretched (`maxNativeZoom`).
 */
export const PRECIP_TYPE_MIN_ZOOM = 3;
export const PRECIP_TYPE_MAX_NATIVE_ZOOM = 9;

/**
 * How frames are drawn. Bump it whenever that changes (zooms, colors,
 * blending): the server then redraws instead of reusing frames drawn the old
 * way, and the version in each tile URL keeps browsers from showing tiles
 * they cached from them.
 */
export const PRECIP_TYPE_RENDER_VERSION = 3;

export function precipTypeTileUrl(time: number): string {
  return `/api/mrms/${time}/{z}/{x}/{y}.png?v=${PRECIP_TYPE_RENDER_VERSION}`;
}

export function precipTypeFrame(time: number): RadarFrame {
  return { time, url: precipTypeTileUrl(time) };
}

export type PrecipKind = "rain" | "snow" | "mix";

/**
 * Color per 5 dBZ step from 5 to 70, one scale per kind.
 *
 * Rain starts in greens rather than NWS's cyan and blue, so that blue only
 * ever means snow. From 20 dBZ up it is the familiar NWS scale. A mix — near
 * freezing, where rain and snow are both likely — is pink, as on most
 * winter radars.
 */
export const PRECIP_SCALES: Record<PrecipKind, [dbz: number, color: string][]> = {
  rain: [
    [5, "#A8E6A3"],
    [10, "#76D46F"],
    [15, "#3FBF3A"],
    [20, "#02FD02"],
    [25, "#01C501"],
    [30, "#008E00"],
    [35, "#FDF802"],
    [40, "#E5BC00"],
    [45, "#FD9500"],
    [50, "#FD0000"],
    [55, "#D40000"],
    [60, "#BC0000"],
    [65, "#F800FD"],
    [70, "#9854C6"],
  ],
  snow: [
    [5, "#D4EBFF"],
    [10, "#B0D7FF"],
    [15, "#86BCFF"],
    [20, "#5C9DF7"],
    [25, "#3A7BE6"],
    [30, "#245AD0"],
    [35, "#1A3FB0"],
    [40, "#1B2A90"],
    [45, "#2A1E85"],
    [50, "#3D1A85"],
    [55, "#521A8A"],
    [60, "#661A90"],
    [65, "#7A1A96"],
    [70, "#8E1A9C"],
  ],
  mix: [
    [5, "#FAD4EA"],
    [10, "#F6B6DB"],
    [15, "#F197CB"],
    [20, "#EB76BA"],
    [25, "#E256A8"],
    [30, "#D33A96"],
    [35, "#BE2584"],
    [40, "#A81873"],
    [45, "#921064"],
    [50, "#7C0A56"],
    [55, "#670749"],
    [60, "#53053D"],
    [65, "#410432"],
    [70, "#310327"],
  ],
};

/** In palette order: the tiles' colors and the cells' kinds follow it. */
export const PRECIP_KINDS: readonly PrecipKind[] = ["rain", "snow", "mix"];
