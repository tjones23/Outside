"use client";

import { formatDateTime } from "@/lib/format";
import type { RoadIssue, RoadLevel, ResortRoads } from "@/lib/roads";

/**
 * Getting to a Colorado resort, from CDOT's COtrip: a line on the resort's
 * row when something's wrong on the drive, and the pieces the sheet's
 * Getting there tab is drawn with.
 */

export const LEVEL_LABEL: Record<RoadLevel, string> = {
  closed: "Closed",
  chains: "Chain law",
  traction: "Traction law",
  caution: "Use caution",
  clear: "No problems reported",
};

/** The dot's color. The words stay in the text color, so they read in both themes. */
const LEVEL_COLOR: Record<RoadLevel, string> = {
  closed: "var(--danger)",
  chains: "var(--danger)",
  traction: "var(--watch)",
  caution: "var(--watch)",
  clear: "var(--hail)",
};

export function Dot({ level }: { level: RoadLevel }) {
  return (
    <span aria-hidden="true" style={{ color: LEVEL_COLOR[level] }}>
      ●
    </span>
  );
}

export function duration(minutes: number): string {
  if (minutes < 60) return `${minutes} min`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m === 0 ? `${h} h` : `${h} h ${m} min`;
}

/**
 * The drive's one-line status for a list row: only for something that
 * changes the trip (see `ResortRoads.notable`), nothing otherwise.
 */
export function RoadLine({ roads }: { roads: ResortRoads | undefined }) {
  if (!roads?.notable) return null;
  return (
    <span className="flex items-center gap-1.5 text-xs text-text" title={`Roads from ${roads.origin}: ${roads.headline}`}>
      <Dot level={roads.level} />
      <span className="truncate">{roads.headline}</span>
    </span>
  );
}

function when(issue: RoadIssue): string | null {
  if (issue.upcoming) {
    return issue.endsAt ? `${formatDateTime(issue.startsAt)} – ${formatDateTime(issue.endsAt)}` : `From ${formatDateTime(issue.startsAt)}`;
  }
  // A seasonal closure "until May" is worth saying; an incident's start time isn't.
  return issue.endsAt ? `Until ${formatDateTime(issue.endsAt)}` : null;
}

export function IssueRow({ issue }: { issue: RoadIssue }) {
  const time = when(issue);
  const summary = (
    <span className="flex min-w-0 items-baseline gap-2">
      <Dot level={issue.upcoming ? "caution" : issue.level} />
      <span className="min-w-0 flex-1">
        <span className="block font-medium">{issue.title}</span>
        {(issue.where || time) && (
          <span className="block text-xs text-muted">{[issue.where, time].filter(Boolean).join(" · ")}</span>
        )}
      </span>
    </span>
  );
  if (!issue.message) return <li className="py-2">{summary}</li>;
  return (
    <li>
      <details className="group">
        <summary className="cursor-pointer list-none py-2 hover:bg-surface-2 [&::-webkit-details-marker]:hidden">{summary}</summary>
        <p className="whitespace-pre-line pb-3 pl-5 text-xs leading-relaxed text-muted">{issue.message}</p>
      </details>
    </li>
  );
}
