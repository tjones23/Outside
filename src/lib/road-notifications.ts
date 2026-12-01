import { LEVEL_RANK, type RoadIssue, type RoadsData } from "./roads";
import type { PlannedNotification } from "./notifications";
import type { SavedLocation } from "./types";

/**
 * Which road changes on the way to a favorite Colorado resort deserve a
 * notification. The same rules as warnings (`notifications.ts`):
 *
 * - Only what changes the trip: a closure, a chain law or a traction law in
 *   force now. Crashes, roadwork, icy spots and planned closures that haven't
 *   started stay on the page.
 * - The first run (`seen === null`) only records a baseline, so turning the
 *   switch on — or opening the app mid-storm — doesn't announce every law
 *   already posted.
 * - One notification per incident, however many favorites it's on the way
 *   to: a chain law on I-70 is one buzz for Vail and Beaver Creek together.
 * - The seen set becomes exactly what's in force now, so it never grows, and
 *   a law that's lifted and later reposted announces itself again. It's kept
 *   up to date even with the switch off, so turning it on later doesn't
 *   replay old ones.
 */

/** At least this bad to notify: closed, chain law, traction law. */
const NOTIFY_AT = LEVEL_RANK.traction;

export function isTripChanging(issue: RoadIssue): boolean {
  return !issue.upcoming && LEVEL_RANK[issue.level] <= NOTIFY_AT;
}

/** "Vail", "Vail and Beaver Creek", "Vail, Beaver Creek and Copper". */
export function listNames(names: string[]): string {
  if (names.length <= 1) return names[0] ?? "";
  return `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
}

export function planRoadNotifications(input: {
  roads: RoadsData;
  seen: string[] | null;
  enabled: boolean;
  locations: SavedLocation[];
}): { toShow: PlannedNotification[]; nextSeen: string[] } {
  const { roads, seen, enabled, locations } = input;

  // Each trip-changing issue, and the favorites (by their saved names) it's on the way to.
  const byIssue = new Map<string, { issue: RoadIssue; places: string[] }>();
  for (const loc of locations) {
    const drive = loc.resortId ? roads.resorts[loc.resortId] : undefined;
    if (!drive) continue;
    for (const issue of drive.issues.filter(isTripChanging)) {
      const entry = byIssue.get(issue.id) ?? { issue, places: [] };
      if (!entry.places.includes(loc.name)) entry.places.push(loc.name);
      byIssue.set(issue.id, entry);
    }
  }

  // With a COtrip feed down this time, what it carried has only gone missing,
  // not ended: keep remembering it, or it would be announced again on recovery.
  const current = [...byIssue.keys()];
  const nextSeen = roads.missing.length > 0 && seen !== null ? [...new Set([...seen, ...current])] : current;
  if (seen === null || !enabled || !roads.enabled) return { toShow: [], nextSeen };

  const already = new Set(seen);
  const toShow: PlannedNotification[] = [];
  for (const [id, { issue, places }] of byIssue) {
    if (already.has(id)) continue;
    const where = issue.where ? ` · ${issue.where}` : "";
    toShow.push({ id: `road:${id}`, title: issue.title, body: `On the way to ${listNames(places)}${where}` });
  }
  return { toShow, nextSeen };
}
