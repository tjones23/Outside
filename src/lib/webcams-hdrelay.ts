/**
 * HDRelay live cams (Arapahoe Basin, Copper, Snowbird, Killington…), which
 * resorts embed in one of two ways:
 *
 * - **watch** — a player at `watch.hdrelay.io/player.html?cam=cam_…`. Its
 *   newest snapshot, the player's poster, is at `/api/public/poster/<cam>`,
 *   which answers 404 for a cam it doesn't know.
 * - **frames** — a camera's UUID, whose newest frame is
 *   `img.hdrelay.com/frames/<uuid>/<profile>/last.jpg`, with a
 *   `Last-Modified` saying when it was taken. The profile is almost always
 *   `default`; Sierra-at-Tahoe names its own.
 *
 * Some pages instead load a player by an id only HDRelay's script can turn
 * into a camera (`<div class="hdrelay-player" data-id>`); those aren't read.
 */

export const hdrelayPosterUrl = (cam: string) => `https://watch.hdrelay.io/api/public/poster/${encodeURIComponent(cam)}`;

export const hdrelayWatchUrl = (cam: string) => `https://watch.hdrelay.io/player.html?cam=${encodeURIComponent(cam)}`;

export const hdrelayFrameUrl = (camera: string, profile = "default") =>
  `https://img.hdrelay.com/frames/${encodeURIComponent(camera)}/${encodeURIComponent(profile)}/last.jpg`;

/** An HTTP date → epoch ms, or null when there's none or it doesn't parse. */
export function parseHttpDate(value: string | null): number | null {
  if (!value) return null;
  const ms = Date.parse(value);
  return Number.isNaN(ms) ? null : ms;
}
