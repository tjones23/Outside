"use client";

import { useState } from "react";
import { formatAgo, formatClock } from "@/lib/format";
import type { ResortWebcams, WebcamImage } from "@/lib/webcams";
import { useNow } from "./providers/useNow";
import { FEED_POLICIES } from "@/lib/feed-policies";
import { usePoll } from "./providers/usePoll";
import { ErrorNote, Loading } from "./ui/controls";

const MINUTE = 60 * 1000;
/** Older than this, a cam's picture says when it's from rather than how long ago. */
const AGO_LIMIT = 6 * 60 * MINUTE;

const link = "underline underline-offset-2 hover:text-text";

/**
 * The resort's webcams: each cam's newest picture, refreshed every few
 * minutes, linking to where it can be watched live. A resort whose cams
 * can't be read here gets its webcam page instead.
 */
export function ResortCams({ resortId, hasFeed, pageUrl }: { resortId: string; hasFeed: boolean; pageUrl: string | null }) {
  const feed = usePoll<ResortWebcams & { fetchedAt: number }>(
    hasFeed ? `/api/webcams?id=${encodeURIComponent(resortId)}` : null,
    FEED_POLICIES.webcams,
    { whenHidden: false, refreshToken: 0 },
  );
  const now = useNow();

  const pageLink = pageUrl && (
    <p className="mt-3 text-xs text-muted-dim">
      <a href={pageUrl} target="_blank" rel="noreferrer noopener" className={link}>
        Webcams on the resort&rsquo;s site ↗
      </a>
    </p>
  );

  if (!hasFeed) {
    return (
      <div className="text-sm">
        <p className="text-muted">This resort&rsquo;s cams can&rsquo;t be shown here yet.</p>
        {pageLink}
      </div>
    );
  }
  const data = feed.data;
  if (!data) {
    if (feed.error) return <ErrorNote>{feed.error}</ErrorNote>;
    return <Loading>Finding the newest pictures…</Loading>;
  }

  return (
    <div className="text-sm">
      <ul className="space-y-4">
        {data.cams.map((cam) => (
          <CamCard key={cam.name} cam={cam} fetchedAt={data.fetchedAt} now={now} fallbackUrl={pageUrl} />
        ))}
      </ul>
      {data.errors.length > 0 && (
        <p className="mt-3 text-xs text-muted-dim">
          {data.errors.length} {data.errors.length === 1 ? "cam" : "cams"} didn&rsquo;t load this time.
        </p>
      )}
      {pageLink}
    </div>
  );
}

function CamCard({
  cam,
  fetchedAt,
  now,
  fallbackUrl,
}: {
  cam: WebcamImage;
  fetchedAt: number;
  now: number;
  fallbackUrl: string | null;
}) {
  // A Roundshot capture has its own address; the others keep one address
  // for whatever's newest, so ask past the browser's copy each poll.
  const src = cam.provider === "roundshot" ? cam.imageUrl : `${cam.imageUrl}?t=${fetchedAt}`;
  const href = cam.watchUrl ?? fallbackUrl;
  const taken =
    cam.takenAt === null ? null
    : now > 0 && now - cam.takenAt < AGO_LIMIT ? formatAgo(cam.takenAt, now)
    : formatClock(cam.takenAt);
  // A 360° panorama is about eleven times as wide as it is tall: shown at a
  // height that reads, and scrolled sideways, rather than squeezed or cropped.
  const panorama = cam.provider === "roundshot";
  const shape = panorama ? "h-56 w-auto max-w-none" : "aspect-video w-full object-cover";
  // The panorama's own viewer, or the live stream; a still frame has neither.
  const captionLink = panorama ? href : cam.watchUrl;
  // Remembered by address, so the next poll's picture gets its own try.
  const [brokenSrc, setBrokenSrc] = useState<string | null>(null);
  const broken = brokenSrc === src;

  const picture = broken ? (
    <div className="flex aspect-video w-full items-center justify-center text-xs text-muted-dim">
      The picture didn&rsquo;t load.
    </div>
  ) : (
    // A plain <img>: the camera company's own image, not an asset Next can optimize.
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} alt={`${cam.name} webcam`} loading="lazy" className={`block ${shape}`} onError={() => setBrokenSrc(src)} />
  );

  return (
    <li>
      <figure className="overflow-hidden rounded-xl border border-line bg-surface-2">
        {panorama ? (
          // Not a link, so a drag across it scrolls rather than opening the page.
          <div className="overflow-x-auto overscroll-x-contain">{picture}</div>
        ) : href ? (
          <a href={href} target="_blank" rel="noreferrer noopener" aria-label={`Watch ${cam.name}`}>
            {picture}
          </a>
        ) : (
          picture
        )}
        <figcaption className="flex items-baseline gap-2 px-3 py-2">
          <span className="min-w-0 flex-1 truncate font-medium">{cam.name}</span>
          {taken && <span className="shrink-0 text-xs tabular-nums text-muted-dim">{taken}</span>}
          {captionLink && (
            <a href={captionLink} target="_blank" rel="noreferrer noopener" className={`shrink-0 text-xs text-muted ${link}`}>
              {panorama ? "360° view ↗" : "Live ↗"}
            </a>
          )}
        </figcaption>
      </figure>
    </li>
  );
}
