"use client";

import { useMemo } from "react";
import { alertContains, byPriority } from "@/lib/alerts";
import { categoryGlyph } from "@/lib/categories";
import { textOn } from "@/lib/color";
import type { DriveLeg, DrivePlan } from "@/lib/drive";
import { formatDateTime, formatMiles } from "@/lib/format";
import { NEARBY_RADIUS_MILES, type NearbyReport } from "@/lib/nearby";
import type { LatLng, StormAlert, StormReport } from "@/lib/types";
import { useLocation } from "./providers/LocationProvider";
import { FEED_POLICIES } from "@/lib/feed-policies";
import { usePoll } from "./providers/usePoll";
import { Dot, duration, IssueRow, LEVEL_LABEL } from "./ResortRoads";
import { ErrorNote, Loading, SectionTitle } from "./ui/controls";


/** A tenth of a degree, about 7 miles: enough to pick the nearest town, no more of where you are than that. */
const coarse = (n: number) => Math.round(n * 10) / 10;

function AlertButton({ alert, onOpen }: { alert: StormAlert; onOpen: (a: StormAlert) => void }) {
  if (alert.isWarning) {
    return (
      <button
        type="button"
        onClick={() => onOpen(alert)}
        className="w-full rounded-xl px-3 py-2 text-left text-sm"
        style={{ background: alert.color, color: textOn(alert.color) }}
      >
        <span className="block font-medium">{alert.event}</span>
        {alert.expires && <span className="block text-xs opacity-90">Until {formatDateTime(alert.expires)}</span>}
      </button>
    );
  }
  return (
    <button
      type="button"
      onClick={() => onOpen(alert)}
      className="w-full rounded-xl border border-line bg-surface-2 px-3 py-2 text-left text-sm"
      style={{ borderLeft: `4px solid ${alert.color}` }}
    >
      <span className="block font-medium">{alert.event}</span>
      {alert.expires && <span className="block text-xs text-muted">Until {formatDateTime(alert.expires)}</span>}
    </button>
  );
}

/** NWS alerts covering any point along a stretch, most important first. */
function alertsAlong(alerts: StormAlert[], points: LatLng[]): StormAlert[] {
  return alerts.filter((a) => points.some((p) => alertContains(a, p))).sort(byPriority);
}

function LegCard({
  leg,
  to,
  alerts,
  onAlert,
}: {
  leg: DriveLeg;
  to: string;
  alerts: StormAlert[];
  onAlert: (a: StormAlert) => void;
}) {
  const along = useMemo(() => alertsAlong(alerts, leg.points), [alerts, leg.points]);
  // What plow drivers report on each stretch is in Road by road; the list is for closures, laws and incidents.
  const now = leg.issues.filter((i) => !i.upcoming && i.kind !== "conditions");
  const rough = leg.segments.filter((s) => s.level !== "clear").length;
  const later = leg.issues.filter((i) => i.upcoming);
  const slower = leg.minutes - leg.usualMinutes;

  return (
    <li className="rounded-xl border border-line bg-surface-2 px-3 py-2.5">
      <div className="flex items-baseline gap-2">
        <span className="min-w-0 flex-1">
          <span className="block font-medium">
            {leg.from} → {to}
          </span>
          {leg.roads && <span className="block text-xs text-muted">{leg.roads}</span>}
        </span>
        {leg.minutes > 0 && (
          <span className="shrink-0 text-right">
            <span className="block font-medium tabular-nums">{duration(leg.minutes)}</span>
            <span className="block text-xs text-muted-dim">
              {leg.live ? (leg.slow && slower > 0 ? `${duration(slower)} slower` : "live") : "usual"}
            </span>
          </span>
        )}
      </div>

      <p className="mt-1.5 flex items-baseline gap-2 text-sm">
        <Dot level={leg.level} />
        <span className={leg.closed ? "font-medium" : ""}>{leg.closed ?? LEVEL_LABEL[leg.level]}</span>
      </p>

      {along.length > 0 && (
        <ul className="mt-2 space-y-1.5" aria-label="Weather alerts along this stretch">
          {along.map((a) => (
            <li key={a.id}>
              <AlertButton alert={a} onOpen={onAlert} />
            </li>
          ))}
        </ul>
      )}

      {now.length > 0 && (
        <ul className="mt-2 divide-y divide-line-soft border-t border-line-soft text-sm">
          {now.map((i) => (
            <IssueRow key={i.id} issue={i} />
          ))}
        </ul>
      )}
      {later.length > 0 && (
        <>
          <p className="mt-2 text-xs font-medium text-muted">Coming up</p>
          <ul className="divide-y divide-line-soft border-t border-line-soft text-sm">
            {later.map((i) => (
              <IssueRow key={i.id} issue={i} />
            ))}
          </ul>
        </>
      )}

      {leg.segments.length > 0 && (
        <details className="mt-1 text-sm">
          <summary className="cursor-pointer py-1 text-xs text-muted hover:text-text">
            Road by road ({leg.segments.length}){rough > 0 && <> · {rough} with snow, ice or wet road</>}
          </summary>
          <ul className="divide-y divide-line-soft">
            {leg.segments.map((s) => (
              <li key={s.id} className="flex items-baseline gap-2 py-1.5">
                <Dot level={s.level} />
                <span className="min-w-0 flex-1 truncate">{s.name}</span>
                <span className="shrink-0 text-xs text-muted">{s.conditions.join(", ") || "No report"}</span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </li>
  );
}

/**
 * The drive to a Colorado resort, stretch by stretch, from the town nearest
 * you. Fetched only once this tab is open; renders nothing for a resort
 * outside Colorado or when the server has no COtrip key.
 */
function Drive({ resortId, resortName, alerts, onAlert }: { resortId: string; resortName: string; alerts: StormAlert[]; onAlert: (a: StormAlert) => void }) {
  const location = useLocation();
  const you = location.coord ? `&lat=${coarse(location.coord[0])}&lon=${coarse(location.coord[1])}` : "";
  const feed = usePoll<DrivePlan>(`/api/drive?resort=${resortId}${you}`, FEED_POLICIES.drive, { whenHidden: false, refreshToken: 0 });
  const plan = feed.data;

  if (!plan) {
    return (
      <section aria-label="Getting there" className="mt-5">
        <SectionTitle>Getting there</SectionTitle>
        {feed.error ? <ErrorNote>{feed.error}</ErrorNote> : <Loading>Checking the roads…</Loading>}
      </section>
    );
  }
  if (!plan.enabled || !plan.covered) return null;

  const approach = plan.approachMinutes ?? 0;
  return (
    <section aria-label="Getting there" className="mt-5">
      <SectionTitle>Getting there</SectionTitle>
      {plan.legs.length === 0 ? (
        <p className="text-sm text-muted">You&rsquo;re about there.</p>
      ) : (
        <>
          <p className="text-sm">
            From <span className="font-medium">{plan.start}</span>
            {plan.fromYou ? <span className="text-muted"> (nearest you)</span> : null}
            {plan.totalMinutes > 0 && (
              <>
                <span className="text-muted"> · about </span>
                <span className="font-medium tabular-nums">{duration(plan.totalMinutes + approach)}</span>
                {approach >= 5 && <span className="text-muted"> with ~{duration(approach)} to get to {plan.start}</span>}
              </>
            )}
          </p>
          {!plan.fromYou && location.available && !location.coord && (
            <button
              type="button"
              onClick={() => void location.request()}
              disabled={location.busy}
              className="mt-1 text-xs text-accent underline underline-offset-2 disabled:opacity-60"
            >
              {location.busy ? "Finding you…" : "Start from where I am"}
            </button>
          )}
          {plan.detour && (
            <p className="mt-2 rounded-xl border border-watch/40 bg-watch/10 px-3 py-2 text-sm">
              <span className="font-medium">Detour: </span>
              {plan.detour}
            </p>
          )}
          <ol className="mt-2 space-y-2">
            {plan.legs.map((leg, i) => (
              <LegCard
                key={`${leg.from}-${i}`}
                leg={leg}
                to={i === plan.legs.length - 1 ? resortName : leg.to}
                alerts={alerts}
                onAlert={onAlert}
              />
            ))}
          </ol>
        </>
      )}
      <p className="mt-2 text-xs text-muted-dim">
        {plan.missing.length > 0 && <>Some of COtrip&rsquo;s feeds didn&rsquo;t load just now. </>}
        Live times are CDOT&rsquo;s measured I-70 drives between Denver and Vail; elsewhere it&rsquo;s a usual dry-road
        drive. Closures, chain and traction laws, crashes and what plow drivers report, from CDOT&rsquo;s{" "}
        <a href="https://www.cotrip.org/" target="_blank" rel="noreferrer noopener" className="underline underline-offset-2 hover:text-text">
          COtrip ↗
        </a>
        {feed.updatedAt && <>, checked {formatDateTime(new Date(feed.updatedAt).toISOString())}</>}; weather alerts along
        each stretch from NWS.
      </p>
    </section>
  );
}

/**
 * The place sheet's Getting there tab: NWS alerts at the place, the drive
 * for a Colorado resort, and storm reports nearby.
 */
export function GettingThere({
  resort,
  here,
  alerts,
  near,
  onAlert,
  onReport,
}: {
  resort: { id: string; name: string } | null;
  /** Alerts covering the place itself. */
  here: StormAlert[];
  /** Every alert, for matching along the drive. */
  alerts: StormAlert[];
  near: NearbyReport[];
  onAlert: (a: StormAlert) => void;
  onReport: (r: StormReport) => void;
}) {
  return (
    <>
      <SectionTitle>Active alerts here</SectionTitle>
      {here.length === 0 ? (
        <p className="text-sm text-muted">None.</p>
      ) : (
        <ul className="space-y-1.5">
          {here.map((w) => (
            <li key={w.id}>
              <AlertButton alert={w} onOpen={onAlert} />
            </li>
          ))}
        </ul>
      )}

      {resort && <Drive resortId={resort.id} resortName={resort.name} alerts={alerts} onAlert={onAlert} />}

      <SectionTitle>Storm reports nearby</SectionTitle>
      <p className="mb-1 text-xs text-muted-dim">Within {NEARBY_RADIUS_MILES} miles, matching your filters.</p>
      {near.length === 0 ? (
        <p className="text-sm text-muted">None.</p>
      ) : (
        <ul className="divide-y divide-line-soft">
          {near.map(({ report: r, miles }) => (
            <li key={r.id}>
              <button
                type="button"
                onClick={() => onReport(r)}
                className="flex w-full items-baseline gap-2 py-2 text-left text-sm hover:text-accent"
              >
                <span aria-hidden="true">{categoryGlyph(r.category)}</span>
                <span className="min-w-0 flex-1 truncate">
                  {r.title} <span className="text-muted-dim">· {r.location}</span>
                </span>
                <span className="shrink-0 text-xs tabular-nums text-muted">{formatMiles(miles)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
