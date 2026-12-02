/**
 * Roundshot 360° panoramas (Aspen Snowmass, Jackson Hole, Telluride…).
 *
 * `backend.roundshot.com/cams/<id>/<size>` redirects to the camera's newest
 * capture, and the image's path names when it was taken in the camera's own
 * time zone: `…/2026-12-02/11-30-00/2026-12-02-11-30-00_default.jpg`. A cam's
 * id is the number in its livecam page's `og:image` (`/cams/792`), or the hash
 * some resorts' pages use directly.
 *
 * `default` is about 2,000 px wide and a quarter of a megabyte; `full` is
 * the whole panorama at two megabytes.
 */
import { zonedTime } from "./resort-conditions";

export const roundshotLatestUrl = (cam: string) => `https://backend.roundshot.com/cams/${encodeURIComponent(cam)}/default`;

const CAPTURE = /\/(\d{4})-(\d{2})-(\d{2})\/(\d{2})-(\d{2})-\d{2}\/[^/]+\.jpg$/;

/** The newest capture's address and when it was taken. Throws when the redirect isn't to a Roundshot image. */
export function parseRoundshotLocation(location: string, timeZone: string): { imageUrl: string; takenAt: number } {
  const url = new URL(location);
  if (url.protocol !== "https:" || !url.hostname.endsWith(".roundshot.com")) {
    throw new Error(`redirected off Roundshot, to ${url.hostname}`);
  }
  const m = CAPTURE.exec(url.pathname);
  if (!m) throw new Error("the image's path has no capture time");
  const [, y, mo, d, h, mi] = m.map(Number);
  return { imageUrl: url.href, takenAt: zonedTime(y, mo - 1, d, h, mi, timeZone) };
}
