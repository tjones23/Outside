"use client";

import { formatDateTime } from "@/lib/format";
import { routeLabel, type RoadIssue, type RoadLevel, type ResortRoads, type RoadsData } from "@/lib/roads";
import type { Feed } from "./providers/usePoll";
import { ErrorNote, SectionTitle } from "./ui/controls";

/**
 * Getting to a Colorado resort, from CDOT's COtrip: a line on the resort's
 * row when something's wrong on the drive, and a section in its sheet.
 */

const LEVEL_LABEL: Record<RoadLevel, string> = {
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

function Dot({ level }: { level: RoadLevel }) {
  return (
    <span aria-hidden="true" style={{ color: LEVEL_COLOR[level] }}>
      ●
    </span>
  );
}

function duration(minutes: number): string {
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

function IssueRow({ issue }: { issue: RoadIssue }) {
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

/**
 * The "Getting there" section of a Colorado resort's sheet: how the drive is
 * right now, I-70 travel times both ways, what's happening on the way and
 * the road stretch by stretch. Renders nothing for a resort COtrip doesn't
 * cover or when the server has no COtrip key.
 */
export function GettingThere({ resortId, feed }: { resortId: string; feed: Feed<RoadsData> }) {
  const data = feed.data;
  if (!data) {
    if (feed.error) {
      return (
        <>
          <SectionTitle>Getting there</SectionTitle>
          <ErrorNote>{feed.error}</ErrorNote>
        </>
      );
    }
    return null;
  }
  const roads = data.resorts[resortId];
  if (!data.enabled || !roads) return null;

  const now = roads.issues.filter((i) => !i.upcoming);
  const later = roads.issues.filter((i) => i.upcoming);

  return (
    <section aria-label="Getting there">
      <SectionTitle>Getting there</SectionTitle>
      <p className="flex items-baseline gap-2 text-sm">
        <Dot level={roads.level} />
        <span>
          <span className="font-medium">{LEVEL_LABEL[roads.level]}</span>
          <span className="text-muted"> on the roads from {roads.origin}</span>
        </span>
      </p>

      {roads.travel.length > 0 && (
        <ul className="mt-2 grid grid-cols-2 gap-2 text-sm">
          {roads.travel.map((t) => (
            <li key={t.label} className="rounded-xl border border-line-soft bg-surface-2 px-3 py-2">
              <span className="block text-xs text-muted">{t.label}</span>
              <span className="block font-medium tabular-nums">
                {duration(t.minutes)}
                {t.slow && <span className="ml-1 text-xs font-normal text-muted">· slow</span>}
              </span>
            </li>
          ))}
        </ul>
      )}

      {now.length > 0 && <ul className="mt-2 divide-y divide-line-soft border-y border-line-soft text-sm">{now.map((i) => <IssueRow key={i.id} issue={i} />)}</ul>}

      {later.length > 0 && (
        <>
          <p className="mt-3 text-xs font-medium text-muted">Coming up</p>
          <ul className="divide-y divide-line-soft border-y border-line-soft text-sm">
            {later.map((i) => (
              <IssueRow key={i.id} issue={i} />
            ))}
          </ul>
        </>
      )}

      {roads.segments.length > 0 && (
        <details className="mt-2 text-sm">
          <summary className="cursor-pointer py-1 text-xs text-muted hover:text-text">Road by road ({roads.segments.length})</summary>
          <ul className="divide-y divide-line-soft">
            {roads.segments.map((s) => (
              <li key={s.id} className="flex items-baseline gap-2 py-1.5">
                <Dot level={s.level} />
                <span className="min-w-0 flex-1 truncate">
                  <span className="text-muted">{routeLabel(s.route)}</span> {s.name}
                </span>
                <span className="shrink-0 text-xs text-muted">{s.conditions.join(", ") || "No report"}</span>
              </li>
            ))}
          </ul>
        </details>
      )}

      <p className="mt-2 text-xs text-muted-dim">
        {data.missing.length > 0 && <>Some of COtrip&rsquo;s feeds didn&rsquo;t load just now. </>}
        From CDOT&rsquo;s{" "}
        <a href="https://www.cotrip.org/" target="_blank" rel="noreferrer noopener" className="underline underline-offset-2 hover:text-text">
          COtrip ↗
        </a>
        {feed.updatedAt && <>, checked {formatDateTime(new Date(feed.updatedAt).toISOString())}</>}.
      </p>
    </section>
  );
}
