/**
 * Cams streamed to YouTube, embedded directly or through CamStreamer.
 *
 * - **youtube** — a live video's id. YouTube keeps a thumbnail of the stream
 *   at `i.ytimg.com/vi/<id>/<size>_live.jpg`, refreshed every few minutes
 *   while it is live. `maxresdefault` (1280×720) is missing for some
 *   streams; `hqdefault` (480×360, letterboxed) is always there for one that
 *   is or was live. A stream that restarts gets a new id, so these go stale:
 *   `npm run check:webcams` finds them.
 * - **camstreamer** — CamStreamer's embed (`camstreamer.com/embed/<key>`)
 *   redirects to the YouTube embed of whatever its camera is streaming now,
 *   so its key keeps working across restarts.
 */

export type YoutubeThumb = "maxresdefault_live" | "hqdefault_live";

const VIDEO_ID = /^[\w-]{11}$/;

export const youtubeThumbUrl = (video: string, size: YoutubeThumb) => `https://i.ytimg.com/vi/${video}/${size}.jpg`;

export const youtubeWatchUrl = (video: string) => `https://www.youtube.com/watch?v=${video}`;

/** `embed` is the path after the host: "embed/<key>", or "yt-embed/<id>/S-<n>" for older cams. */
export const camstreamerEmbedUrl = (embed: string) => `https://camstreamer.com/${embed}`;

/** The YouTube video a CamStreamer embed redirects to. Throws when it redirects anywhere else. */
export function parseCamstreamerLocation(location: string): string {
  const url = new URL(location);
  const host = url.hostname.replace(/^www\./, "");
  const id = url.pathname.match(/^\/embed\/([^/]+)$/)?.[1];
  // "live_stream" (a channel's current stream) is eleven characters too, but isn't a video.
  if ((host !== "youtube.com" && host !== "youtube-nocookie.com") || !id || !VIDEO_ID.test(id) || id === "live_stream") {
    throw new Error(`didn't redirect to a YouTube video (went to ${url.hostname}${url.pathname})`);
  }
  return id;
}
