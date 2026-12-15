/**
 * How long the browser keeps each `/api/*` feed before asking again.
 *
 * The server already caches every upstream source (see `next.config.ts`);
 * these windows are the browser's side of that, so opening a place or a
 * resort a second time shows what it already has instead of starting over.
 *
 * - `freshMs`: how long a copy counts as current. While it is, the feed
 *   isn't requested at all — reopening a place, switching tabs, or another
 *   component asking for the same URL all reuse it. It's also the poll
 *   interval while the feed is on screen. Each is matched to how often the
 *   source itself changes and to the server's `revalidate` for it: asking
 *   sooner than the server refreshes can't get anything newer.
 * - `keepMs`: how long an out-of-date copy may still be shown (with its
 *   "updated" time) while the new one loads. Past this it's too old to be
 *   useful and the feed shows "loading" instead.
 * - `persist`: also keep it on this device (IndexedDB), so a reload or
 *   reopening the app later doesn't start from nothing. Only the per-place
 *   feeds, which are small; the storm map's national feeds are megabytes and
 *   change too fast for a stored copy to be worth much.
 */

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;

export interface FeedPolicy {
  freshMs: number;
  keepMs: number;
  persist: boolean;
}

export const FEED_POLICIES = {
  // NWS offices reissue the 7-day forecast a few times a day and nudge the
  // grid in between; the server rechecks every 15 minutes.
  pointForecast: { freshMs: 15 * MINUTE, keepMs: 6 * HOUR, persist: true },
  // The 15-day snow blend: the fastest models (HRRR, HRDPS, NBM) run hourly,
  // the global ones and ensembles every 6 hours. Half an hour catches each
  // hourly run soon after the server picks it up.
  snowBlend: { freshMs: 30 * MINUTE, keepMs: 6 * HOUR, persist: true },
  // SNOTEL stations report hourly and NRCS posts within the hour.
  snowGround: { freshMs: 30 * MINUTE, keepMs: 6 * HOUR, persist: true },
  // Every SNOTEL station's latest depth, for the resort list's badges.
  snowDepths: { freshMs: 30 * MINUTE, keepMs: 6 * HOUR, persist: true },
  // A resort's own report: the snow report lands early each morning, but
  // lifts open, hold and close through the day. The server's copy is at most
  // 5 minutes old (its `expire`), so polling every 5 catches each change
  // within minutes. A copy more than a few hours old says too little about
  // what's spinning now to show even for a moment.
  resortConditions: { freshMs: 5 * MINUTE, keepMs: 3 * HOUR, persist: true },
  // Webcam stills refresh every few to ten minutes at the source.
  webcams: { freshMs: 5 * MINUTE, keepMs: 30 * MINUTE, persist: true },
  // COtrip closures, chain laws and travel times change minute to minute.
  roads: { freshMs: 5 * MINUTE, keepMs: 30 * MINUTE, persist: true },
  // The drive to a resort is built from the roads feed plus live alerts.
  drive: { freshMs: 5 * MINUTE, keepMs: 30 * MINUTE, persist: true },
} as const satisfies Record<string, FeedPolicy>;

/**
 * A plain poll interval, for the feeds with no policy of their own (the
 * storm map's): current for one interval, shown while refreshing for three,
 * kept in memory for this page only.
 */
export function intervalPolicy(intervalMs: number): FeedPolicy {
  return { freshMs: intervalMs, keepMs: 3 * intervalMs, persist: false };
}
