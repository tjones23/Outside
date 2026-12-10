"use client";

import { useId, useState, type ReactNode } from "react";
import { usePlaceTab, type PlaceTab } from "@/lib/client-store";
import { alertsContaining, reportsNear } from "@/lib/nearby";
import { conditionsSite } from "@/lib/resort-conditions";
import { midFt, type Resort } from "@/lib/resorts";
import { webcamFeed } from "@/lib/webcams";
import type { StormAlert, StormReport } from "@/lib/types";
import { AlertDetail, ReportDetail } from "./Details";
import { FifteenDay } from "./FifteenDay";
import { GettingThere } from "./GettingThere";
import { PassBadge } from "./PassBadge";
import { ResortCams } from "./ResortCams";
import { ResortConditions } from "./ResortConditions";
import { SnowGround } from "./SnowGround";
import { Sheet } from "./ui/Sheet";
import { tabId, tabPanelId, Tabs } from "./ui/Tabs";
import { Switch } from "./ui/controls";

export interface PlacePoint {
  name: string;
  lat: number;
  lon: number;
}

const feet = (ft: number) => `${ft.toLocaleString()} ft`;

/**
 * One place, opened, in tabs: the next 15 days (NWS's week on the models'
 * snow blend); for a ski resort, its conditions (the resort's own report,
 * lifts and trails, and SNOTEL's depth); getting there (alerts here, the
 * drive for a Colorado resort, storm reports nearby); and a resort's cams.
 * Used for saved places, where you are, and ski resorts. A saved place you've
 * marked for skiing gets the ski forecast and what's on the ground too; the
 * rest of a resort's (its report, lifts, cams, pass) has no source for it.
 */
export function PlaceSheet({
  place,
  resort,
  ski = false,
  onSkiingChange,
  alerts,
  reports,
  actions,
  onClose,
}: {
  place: PlacePoint;
  /** Set for a ski resort, saved or not. */
  resort?: Resort | null;
  /** A place to ski: a resort (even before its details load) or a saved place marked for skiing. */
  ski?: boolean;
  /** Set for a saved place that isn't a resort, to mark it for skiing or not. */
  onSkiingChange?: (skiing: boolean) => void;
  alerts: StormAlert[];
  reports: StormReport[];
  actions?: ReactNode;
  onClose: () => void;
}) {
  const [alert, setAlert] = useState<StormAlert | null>(null);
  const ids = useId();
  const { tab: chosen, setTab } = usePlaceTab();
  const hasFeed = resort ? webcamFeed(resort.id) !== null : false;
  const hasCams = hasFeed || Boolean(resort?.webcams);
  const skiSpot = ski || Boolean(resort);
  // The last tab chosen, unless this place hasn't got it (Cams are resorts'
  // only, Conditions places to ski's); the choice itself is kept for the next
  // place that does.
  const tab: PlaceTab =
    (chosen === "cams" && !hasCams) || (chosen === "conditions" && !skiSpot) ? "forecast" : chosen;
  const [seen, setSeen] = useState<Set<PlaceTab>>(() => new Set([tab]));
  const choose = (next: PlaceTab) => {
    setTab(next);
    setSeen((prev) => (prev.has(next) ? prev : new Set(prev).add(next)));
  };
  const [report, setReport] = useState<StormReport | null>(null);
  const point: [number, number] = [place.lat, place.lon];
  const here = alertsContaining(alerts, point);
  const near = reportsNear(reports, point);
  const warned = here.some((a) => a.isWarning);

  if (alert) return <AlertDetail alert={alert} onClose={() => setAlert(null)} />;
  if (report) return <ReportDetail report={report} onClose={() => setReport(null)} />;

  const travelLabel = (
    <span className="inline-flex items-center gap-1">
      {resort ? "Getting there" : "Alerts"}
      {here.length > 0 && (
        <span
          className={`inline-block h-1.5 w-1.5 rounded-full ${warned ? "bg-danger" : "bg-watch"}`}
          aria-label={`${here.length} active ${here.length === 1 ? "alert" : "alerts"}`}
        />
      )}
    </span>
  );

  return (
    <Sheet title={place.name} onClose={onClose} actions={actions}>
      {resort ? (
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-dim">
          <PassBadge pass={resort.pass} />
          {resort.baseFt !== null && resort.topFt !== null && (
            <span>
              {feet(resort.baseFt)} – {feet(resort.topFt)}
            </span>
          )}
          {resort.website && (
            <a
              href={resort.website}
              target="_blank"
              rel="noreferrer noopener"
              className="underline underline-offset-2 hover:text-text"
            >
              Resort website ↗
            </a>
          )}
        </p>
      ) : (
        <p className="text-xs text-muted-dim">
          {place.lat.toFixed(3)}, {place.lon.toFixed(3)}
        </p>
      )}
      {onSkiingChange && (
        <div className="mt-2 rounded-xl border border-line bg-surface-2 px-3">
          <Switch
            label="Place to ski"
            description="Adds powder days, the ski window and the snow on the ground, as for a resort."
            checked={ski}
            onChange={onSkiingChange}
          />
        </div>
      )}

      <Tabs
        label="Place details"
        idPrefix={ids}
        value={tab}
        onChange={choose}
        tabs={[
          { value: "forecast", label: "15-day" },
          ...(skiSpot ? [{ value: "conditions" as const, label: "Conditions" }] : []),
          { value: "travel", label: travelLabel },
          ...(hasCams ? [{ value: "cams" as const, label: "Cams" }] : []),
        ]}
        className="sticky -top-4 z-10 -mx-5 mt-4 border-b border-line-soft bg-surface px-5 py-2"
      />

      {/* Each tab mounts the first time it's opened and stays mounted, so
          switching back is instant and each tab's requests (the model blend,
          the resort's report, the drive) only go out for someone who looks. */}
      <TabPanel ids={ids} value="forecast" tab={tab} seen={seen}>
        <FifteenDay
          lat={place.lat}
          lon={place.lon}
          elevationFt={resort ? midFt(resort) : null}
          baseFt={resort?.baseFt ?? null}
          topFt={resort?.topFt ?? null}
          ski={skiSpot}
        />
      </TabPanel>
      {skiSpot && (
        <TabPanel ids={ids} value="conditions" tab={tab} seen={seen}>
          {resort && conditionsSite(resort.id) && <ResortConditions resortId={resort.id} />}
          <SnowGround lat={place.lat} lon={place.lon} elevationFt={resort ? midFt(resort) : null} />
        </TabPanel>
      )}
      <TabPanel ids={ids} value="travel" tab={tab} seen={seen}>
        <GettingThere
          resort={resort ? { id: resort.id, name: resort.name } : null}
          here={here}
          alerts={alerts}
          near={near}
          onAlert={setAlert}
          onReport={setReport}
        />
      </TabPanel>
      {resort && hasCams && (
        <TabPanel ids={ids} value="cams" tab={tab} seen={seen}>
          <ResortCams resortId={resort.id} hasFeed={hasFeed} pageUrl={resort.webcams} />
        </TabPanel>
      )}
    </Sheet>
  );
}

function TabPanel({
  ids,
  value,
  tab,
  seen,
  children,
}: {
  ids: string;
  value: PlaceTab;
  tab: PlaceTab;
  seen: Set<PlaceTab>;
  children: ReactNode;
}) {
  const active = value === tab;
  return (
    <div
      role="tabpanel"
      id={tabPanelId(ids, value)}
      aria-labelledby={tabId(ids, value)}
      hidden={!active}
      tabIndex={0}
      className="pt-3 focus-visible:outline-none"
    >
      {(active || seen.has(value)) && children}
    </div>
  );
}
