/**
 * Open every resort's webcam link in `public/resorts.json` and report the
 * ones that are gone.
 *
 * Resorts move their cam pages between seasons, and the links are kept by
 * hand in `scripts/build-resorts.ts`. A 404, a 410 or a site that doesn't
 * answer fails; anything else passes. Several resorts (Vail Resorts and some
 * Alterra mountains) answer scripts with a bot check rather than the page, and
 * those still pass: the check can't see past them.
 *
 * Then it reads every cam in `WEBCAM_FEEDS` the way the app does, and lists
 * the ones that have gone: a YouTube stream that restarted under a new id, an
 * HDRelay camera that was renamed, a Roundshot that stopped updating.
 *
 *   npm run check:webcams
 */
import { readFileSync } from "node:fs";
import type { Resort } from "../src/lib/resorts";
import { fetchWebcams } from "../src/lib/sources/upstream";
import { WEBCAM_FEEDS } from "../src/lib/webcams";

const CONCURRENCY = 8;
const GONE = new Set([404, 410]);

async function status(url: string): Promise<string> {
  try {
    const response = await fetch(url, {
      redirect: "follow",
      signal: AbortSignal.timeout(20_000),
      headers: { "User-Agent": "Mozilla/5.0 (Outside check-webcams; https://github.com/tjones23/Outside)" },
    });
    await response.body?.cancel();
    return GONE.has(response.status) ? `HTTP ${response.status}` : "";
  } catch (error) {
    return (error as Error).message;
  }
}

/** A Roundshot image older than this has stopped updating; they capture every ten minutes. */
const STALE_MS = 6 * 60 * 60 * 1000;

/** Every feed's cams; true when all of them read. */
async function checkFeeds(): Promise<boolean> {
  const now = Date.now();
  let total = 0;
  const failed: string[] = [];
  const results = await Promise.all(
    WEBCAM_FEEDS.map((feed) =>
      fetchWebcams(feed).catch((error: Error) => ({ name: feed.name, cams: [], errors: [error.message] })),
    ),
  );
  for (const [i, result] of results.entries()) {
    total += WEBCAM_FEEDS[i].cams.length;
    for (const error of result.errors) failed.push(`${result.name} — ${error}`);
    for (const cam of result.cams) {
      if (cam.takenAt !== null && now - cam.takenAt > STALE_MS) {
        failed.push(`${result.name} — ${cam.name}: newest image is from ${new Date(cam.takenAt).toISOString()}`);
      }
    }
  }
  for (const line of failed) console.log(`  \x1b[31m✗\x1b[0m ${line}`);
  console.log(`\n${total - failed.length} of ${total} cams read.`);
  return failed.length === 0;
}

async function checkPages(): Promise<boolean> {
  const { resorts } = JSON.parse(readFileSync("public/resorts.json", "utf8")) as { resorts: Resort[] };
  const links = [...new Set(resorts.flatMap((r) => (r.webcams ? [r.webcams] : [])))];
  const failed: [string, string][] = [];
  const queue = [...links];
  await Promise.all(
    Array.from({ length: CONCURRENCY }, async () => {
      for (let url = queue.shift(); url; url = queue.shift()) {
        const problem = await status(url);
        if (problem) failed.push([url, problem]);
      }
    }),
  );
  for (const [url, problem] of failed) console.log(`  \x1b[31m✗\x1b[0m ${url}  ${problem}`);
  console.log(`\n${links.length - failed.length} of ${links.length} webcam links answer.`);
  return failed.length === 0;
}

async function main(): Promise<void> {
  const pages = await checkPages();
  console.log();
  const feeds = await checkFeeds();
  process.exit(pages && feeds ? 0 : 1);
}

main();
