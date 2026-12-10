"use client";

import { useEffect } from "react";
import {
  readSeenAlerts,
  readSeenRoads,
  useFilters,
  useNotificationSettings,
  useSavedLocations,
  writeSeenAlerts,
  writeSeenRoads,
} from "@/lib/client-store";
import { planNotifications } from "@/lib/notifications";
import { planRoadNotifications } from "@/lib/road-notifications";
import type { RoadsData } from "@/lib/roads";
import { useStormData } from "./providers/StormDataProvider";
import { FEED_POLICIES } from "@/lib/feed-policies";
import { usePoll } from "./providers/usePoll";


/**
 * Turns each new alerts poll into notifications, while any tab is open.
 *
 * There is no push server: notifications come from this page noticing a new
 * warning on its once-a-minute poll. Closing every tab stops them — the same
 * as the mobile app, which only checked on refresh.
 */

export async function registerServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (!window.isSecureContext || !("serviceWorker" in navigator)) return null;
  try {
    return await navigator.serviceWorker.register("/sw.js");
  } catch {
    return null;
  }
}

async function show(id: string, title: string, body: string, url = "/alerts"): Promise<void> {
  if (!("Notification" in window) || Notification.permission !== "granted") return;
  const options: NotificationOptions = {
    body,
    // One notification per warning, even when two tabs both decide to show it.
    tag: id,
    icon: "/icon/large",
    data: { url },
  };
  const registration = await registerServiceWorker();
  if (registration) {
    await registration.showNotification(title, options);
    return;
  }
  try {
    new Notification(title, options);
  } catch {
    // Some browsers only allow worker-shown notifications.
  }
}

export function AlertNotifier() {
  const { alerts } = useStormData();
  const { settings } = useNotificationSettings();
  const { locations } = useSavedLocations();
  const { filters } = useFilters("alerts");

  const data = alerts.data?.alerts;
  const updatedAt = alerts.updatedAt;

  useEffect(() => {
    void registerServiceWorker();
  }, []);

  // Once per successful poll. Settings changes on their own don't re-run the
  // plan, so toggling a switch can't replay warnings already on the map.
  useEffect(() => {
    if (!data || updatedAt === null) return;
    const plan = planNotifications({ alerts: data, seen: readSeenAlerts(), settings, locations, filters });
    writeSeenAlerts(plan.nextSeen);
    for (const n of plan.toShow) void show(n.id, n.title, n.body);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- see above
  }, [updatedAt]);

  // Roads to favorite Colorado resorts: polled only while that's switched on
  // and there's a resort to watch. Switching it on in Settings clears the
  // seen set, so the first poll records a baseline instead of announcing
  // what's already posted; a reload keeps it, so whatever started while the
  // app was closed is still announced (see road-notifications.ts).
  const watchRoads = settings.roadAlerts && locations.some((l) => l.resortId);
  const roads = usePoll<RoadsData>(watchRoads ? "/api/roads" : null, FEED_POLICIES.roads, { whenHidden: true, refreshToken: 0 });
  const roadData = roads.data;
  const roadsAt = roads.updatedAt;

  useEffect(() => {
    if (!roadData || roadsAt === null) return;
    const plan = planRoadNotifications({ roads: roadData, seen: readSeenRoads(), enabled: settings.roadAlerts, locations });
    writeSeenRoads(plan.nextSeen);
    for (const n of plan.toShow) void show(n.id, n.title, n.body, "/locations");
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per poll, as above
  }, [roadsAt]);

  return null;
}
