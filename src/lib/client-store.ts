"use client";

import { useCallback, useSyncExternalStore } from "react";
import type { AlertSort } from "./alerts";
import { DEFAULT_FILTERS, normalizeAlertsFilters, normalizeFilters, CATEGORY_KEY, type FilterScope } from "./filters";
import { newId } from "./id";
import { REPORT_RADIUS_OPTIONS } from "./nearby";
import { placeInSlots, SKI_PASSES, type ResortSort, type SkiPass } from "./resorts";
import { PREF_KEYS, PREF_PREFIX, SYNCED_PREF_KEYS, type PrefValues } from "./synced-prefs";
import { DEFAULT_THEME_PREFERENCE, parseThemePreference, THEME_STORAGE_KEY, type ThemePreference } from "./theme";
import type { AlertGroup, FilterSettings, NotificationSettings, SavedLocation, StormCategory } from "./types";

/**
 * Everything personal: filters, saved places, notification settings, the
 * theme.
 *
 * It's always read from and written to this browser's localStorage, so
 * every page has it instantly, before any request. Signed in to an account,
 * that's a local copy: account-sync.ts sends each change to the account and
 * brings the account's values back in (`applyAccountPrefs`), so every
 * browser signed in to it shows the same places and settings. Signed out,
 * it's this browser's alone, as it always was.
 *
 * The pattern is WhatsGood's: `useSyncExternalStore` over localStorage,
 * which gives a correct server snapshot for free and keeps tabs in sync
 * through the `storage` event.
 *
 * Every access is wrapped: localStorage throws in private-browsing modes and
 * when site data is blocked, and a preference is never worth breaking a page.
 */

const PREFIX = PREF_PREFIX;
const FILTERS_KEYS: Record<FilterScope, string> = {
  map: PREF_KEYS.filtersMap,
  reports: PREF_KEYS.filtersReports,
  alerts: PREF_KEYS.filtersAlerts,
};
const LOCATIONS_KEY = PREF_KEYS.locations;
const NOTIFY_KEY = PREF_KEYS.notify;
const PLACE_TAB_KEY = PREF_KEYS.placeTab;
const PLACES_VIEW_KEY = PREF_KEYS.placesView;
const FAVORITES_VIEW_KEY = PREF_KEYS.favoritesView;
const RESORT_PREFS_KEY = PREF_KEYS.resortPrefs;
// v2: every NWS warning, not just tornado and severe thunderstorm. A new key
// re-records the baseline, so the heat, flood and coastal warnings already in
// effect the first time this version runs don't all notify at once.
const SEEN_ALERTS_KEY = `${PREFIX}:seen-alerts:v2`;
const SEEN_ROADS_KEY = `${PREFIX}:seen-roads:v1`;

const DEFAULT_NOTIFY: NotificationSettings = { savedLocationAlerts: false, anyWarningAlerts: false, roadAlerts: false };
const EMPTY_LOCATIONS: SavedLocation[] = [];

/** Last parsed value per key, reused while the stored string is unchanged. */
const snapshots = new Map<string, { raw: string | null; value: unknown }>();

function readRaw(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

/**
 * Parse once per distinct stored string. `useSyncExternalStore` compares by
 * identity, so returning a freshly parsed object on every read would loop.
 */
function readSnapshot<T>(key: string, parse: (value: unknown) => T, fallback: T): T {
  const raw = readRaw(key);
  const cached = snapshots.get(key);
  if (cached && cached.raw === raw) return cached.value as T;

  let value = fallback;
  if (raw) {
    try {
      value = parse(JSON.parse(raw));
    } catch {
      value = fallback;
    }
  }
  snapshots.set(key, { raw, value });
  return value;
}

const subscribers = new Map<string, (onChange: () => void) => () => void>();

function subscriberFor(key: string) {
  let existing = subscribers.get(key);
  if (existing) return existing;
  existing = (onChange: () => void) => {
    window.addEventListener(`${PREFIX}:${key}`, onChange);
    // Fires only for *other* tabs, which is why we dispatch our own event too.
    window.addEventListener("storage", onChange);
    return () => {
      window.removeEventListener(`${PREFIX}:${key}`, onChange);
      window.removeEventListener("storage", onChange);
    };
  };
  subscribers.set(key, existing);
  return existing;
}

/** Told of every preference this browser changes, so account-sync can send it on. */
let onWrite: ((key: string, json: string) => void) | null = null;

export function setPrefWriteListener(listener: ((key: string, json: string) => void) | null): void {
  onWrite = listener;
}

/** Stores a value and tells this tab's subscribers; other tabs hear through `storage`. */
function store(key: string, json: string | null): void {
  try {
    if (json === null) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, json);
  } catch {
    // Quota exceeded or storage blocked; nothing more to do.
  }
  snapshots.delete(key);
  window.dispatchEvent(new Event(`${PREFIX}:${key}`));
}

function persist(key: string, value: unknown): void {
  const json = JSON.stringify(value);
  store(key, json);
  onWrite?.(key, json);
}

// --- The account's copy (see account-sync.ts) --------------------------------

/** This browser's stored value of every preference an account carries. */
export function readLocalPrefs(): PrefValues {
  const out: PrefValues = {};
  for (const key of SYNCED_PREF_KEYS) {
    const raw = readRaw(key);
    if (raw !== null) out[key] = raw;
  }
  return out;
}

/** Brings the account's values in, without sending them back. Unchanged values cause no re-render. */
export function applyAccountPrefs(values: PrefValues): void {
  for (const [key, json] of Object.entries(values)) {
    if (SYNCED_PREF_KEYS.includes(key) && readRaw(key) !== json) store(key, json);
  }
}

/** Back to the defaults — after signing out, so the next person here doesn't see the account's places. */
export function clearLocalPrefs(): void {
  for (const key of SYNCED_PREF_KEYS) if (readRaw(key) !== null) store(key, null);
}

function useStored<T>(key: string, parse: (value: unknown) => T, fallback: T): T {
  return useSyncExternalStore(
    subscriberFor(key),
    () => readSnapshot(key, parse, fallback),
    () => fallback,
  );
}

/** True once the client has taken over from server-rendered markup. */
export function useHydrated(): boolean {
  return useSyncExternalStore(
    () => () => {},
    () => true,
    () => false,
  );
}

// --- Filters ---------------------------------------------------------------

// The alerts page starts from the set every page used to share, so the hazards
// chosen there survive the split. The reports page starts from the defaults:
// the shared set's storm types were as often switched off for the map's sake.
if (typeof window !== "undefined" && readRaw(FILTERS_KEYS.alerts) === null) {
  const shared = readRaw(FILTERS_KEYS.map);
  if (shared !== null) {
    try {
      window.localStorage.setItem(FILTERS_KEYS.alerts, shared);
    } catch {
      // Storage blocked; the alerts page falls back to the defaults.
    }
  }
}

function readFilters(key: string): FilterSettings {
  return readSnapshot(key, normalizeFilters, DEFAULT_FILTERS);
}

/** One page's filters — see `FILTER_SCOPES`. */
export function useFilters(scope: FilterScope) {
  const key = FILTERS_KEYS[scope];
  const filters = useStored(key, scope === "alerts" ? normalizeAlertsFilters : normalizeFilters, DEFAULT_FILTERS);

  // Read the latest stored value rather than closing over `filters`, so two
  // quick changes in one event can't overwrite each other.
  const update = useCallback(
    (patch: Partial<FilterSettings>) => {
      persist(key, normalizeFilters({ ...readFilters(key), ...patch }));
    },
    [key],
  );

  const toggleCategory = useCallback(
    (category: StormCategory) => {
      const field = CATEGORY_KEY[category];
      const current = readFilters(key);
      persist(key, { ...current, [field]: !current[field] });
    },
    [key],
  );

  const toggleAlertGroup = useCallback(
    (group: AlertGroup) => {
      const current = readFilters(key);
      const on = current.alertGroups.includes(group);
      persist(
        key,
        normalizeFilters({
          ...current,
          alertGroups: on ? current.alertGroups.filter((g) => g !== group) : [...current.alertGroups, group],
        }),
      );
    },
    [key],
  );

  const reset = useCallback(() => persist(key, DEFAULT_FILTERS), [key]);

  return { filters, update, toggleCategory, toggleAlertGroup, reset };
}

// --- Saved locations --------------------------------------------------------

function parseLocations(value: unknown): SavedLocation[] {
  if (!Array.isArray(value)) return EMPTY_LOCATIONS;
  return value.flatMap((item): SavedLocation[] => {
    const r = item as Record<string, unknown>;
    if (typeof r?.id !== "string" || typeof r.name !== "string") return [];
    if (typeof r.lat !== "number" || typeof r.lon !== "number") return [];
    if (!Number.isFinite(r.lat) || !Number.isFinite(r.lon)) return [];
    return [
      {
        id: r.id,
        name: r.name,
        lat: r.lat,
        lon: r.lon,
        addedAt: typeof r.addedAt === "number" ? r.addedAt : 0,
        ...(typeof r.resortId === "string" ? { resortId: r.resortId } : {}),
        ...(r.skiing === true ? { skiing: true } : {}),
      },
    ];
  });
}

function readLocations(): SavedLocation[] {
  return readSnapshot(LOCATIONS_KEY, parseLocations, EMPTY_LOCATIONS);
}

export function useSavedLocations() {
  const locations = useStored(LOCATIONS_KEY, parseLocations, EMPTY_LOCATIONS);

  const add = useCallback(
    (name: string, lat: number, lon: number, resortId?: string, skiing = false): SavedLocation => {
      const location: SavedLocation = {
        id: newId(),
        name: name.trim() || "Saved place",
        lat,
        lon,
        addedAt: Date.now(),
        ...(resortId ? { resortId } : {}),
        ...(skiing && !resortId ? { skiing: true } : {}),
      };
      persist(LOCATIONS_KEY, [...readLocations(), location]);
      return location;
    },
    [],
  );

  const remove = useCallback((id: string) => {
    persist(
      LOCATIONS_KEY,
      readLocations().filter((l) => l.id !== id),
    );
  }, []);

  const rename = useCallback((id: string, name: string) => {
    const trimmed = name.trim();
    if (!trimmed) return;
    persist(
      LOCATIONS_KEY,
      readLocations().map((l) => (l.id === id ? { ...l, name: trimmed } : l)),
    );
  }, []);

  /** Mark a saved place as a place to ski, or not. Resorts are always ski places, so they're left alone. */
  const setSkiing = useCallback((id: string, skiing: boolean) => {
    persist(
      LOCATIONS_KEY,
      readLocations().map((l) => {
        if (l.id !== id || l.resortId !== undefined) return l;
        const next = { ...l };
        if (skiing) next.skiing = true;
        else delete next.skiing;
        return next;
      }),
    );
  }, []);

  /**
   * Put the places named in `ids` in that order, among the spots they hold now,
   * so one group (saved places or ski resorts) reorders without moving the other.
   */
  const reorder = useCallback((ids: string[]) => {
    const list = readLocations();
    const next = placeInSlots(list, ids);
    if (next !== list && next.some((l, i) => l !== list[i])) persist(LOCATIONS_KEY, next);
  }, []);

  /** Point favorites at their resort's new id (saved place id → resort id). */
  const relink = useCallback((moves: Map<string, string>) => {
    persist(
      LOCATIONS_KEY,
      readLocations().map((l) => (moves.has(l.id) ? { ...l, resortId: moves.get(l.id)! } : l)),
    );
  }, []);

  return { locations, add, remove, rename, setSkiing, reorder, relink };
}

// --- Notification settings --------------------------------------------------

function parseNotify(value: unknown): NotificationSettings {
  const r = (value ?? {}) as Record<string, unknown>;
  return {
    savedLocationAlerts: r.savedLocationAlerts === true,
    anyWarningAlerts: r.anyWarningAlerts === true,
    roadAlerts: r.roadAlerts === true,
  };
}

export function useNotificationSettings() {
  const settings = useStored(NOTIFY_KEY, parseNotify, DEFAULT_NOTIFY);
  const update = useCallback((patch: Partial<NotificationSettings>) => {
    persist(NOTIFY_KEY, {
      ...readSnapshot(NOTIFY_KEY, parseNotify, DEFAULT_NOTIFY),
      ...patch,
    });
  }, []);
  return { settings, update };
}

// --- Place sheet tab ----------------------------------------------------------

export const PLACE_TABS = ["forecast", "conditions", "travel", "cams"] as const;
export type PlaceTab = (typeof PLACE_TABS)[number];

/** Tabs from before the 15-day / Conditions / Getting there split, and where they went. */
const OLD_PLACE_TABS: Record<string, PlaceTab> = { snow: "forecast", reports: "travel" };

function parsePlaceTab(value: unknown): PlaceTab {
  if (typeof value === "string" && value in OLD_PLACE_TABS) return OLD_PLACE_TABS[value];
  return PLACE_TABS.includes(value as PlaceTab) ? (value as PlaceTab) : "forecast";
}

/** The tab a place opens on: the last one chosen, so a skier lands on snow every time. */
export function usePlaceTab() {
  const tab = useStored(PLACE_TAB_KEY, parsePlaceTab, "forecast");
  const setTab = useCallback((next: PlaceTab) => persist(PLACE_TAB_KEY, next), []);
  return { tab, setTab };
}

// --- Places page ---------------------------------------------------------------

export const PLACES_VIEWS = ["favorites", "resorts"] as const;
export type PlacesView = (typeof PLACES_VIEWS)[number];

function parsePlacesView(value: unknown): PlacesView {
  return PLACES_VIEWS.includes(value as PlacesView) ? (value as PlacesView) : "favorites";
}

/** Favorites or ski resorts: the last one looked at. */
export function usePlacesView() {
  const view = useStored(PLACES_VIEW_KEY, parsePlacesView, "favorites");
  const setView = useCallback((next: PlacesView) => persist(PLACES_VIEW_KEY, next), []);
  return { view, setView };
}

export const FAVORITES_VIEWS = ["places", "resorts"] as const;
export type FavoritesView = (typeof FAVORITES_VIEWS)[number];

function parseFavoritesView(value: unknown): FavoritesView {
  return FAVORITES_VIEWS.includes(value as FavoritesView) ? (value as FavoritesView) : "places";
}

/** In Favorites, saved places or starred ski resorts: the last one looked at. */
export function useFavoritesView() {
  const view = useStored(FAVORITES_VIEW_KEY, parseFavoritesView, "places");
  const setView = useCallback((next: FavoritesView) => persist(FAVORITES_VIEW_KEY, next), []);
  return { view, setView };
}

export interface ResortPrefs {
  /** A state picked by hand; null follows the viewer's location. */
  state: string | null;
  sort: ResortSort;
  /** Empty shows every pass. */
  passes: SkiPass[];
  /** Custom order per state, resort ids. */
  order: Record<string, string[]>;
  /** Only the starred resorts. */
  favoritesOnly: boolean;
}

const DEFAULT_RESORT_PREFS: ResortPrefs = { state: null, sort: "distance", passes: [], order: {}, favoritesOnly: false };

function parseResortPrefs(value: unknown): ResortPrefs {
  const r = (value ?? {}) as Record<string, unknown>;
  const order: Record<string, string[]> = {};
  if (r.order && typeof r.order === "object") {
    for (const [state, ids] of Object.entries(r.order as Record<string, unknown>)) {
      if (/^[A-Z]{2}$/.test(state) && Array.isArray(ids)) order[state] = ids.filter((id): id is string => typeof id === "string");
    }
  }
  return {
    state: typeof r.state === "string" && /^[A-Z]{2}$/.test(r.state) ? r.state : null,
    sort: r.sort === "custom" ? "custom" : "distance",
    passes: Array.isArray(r.passes) ? SKI_PASSES.filter((p) => (r.passes as unknown[]).includes(p)) : [],
    order,
    favoritesOnly: r.favoritesOnly === true,
  };
}

export function useResortPrefs() {
  const prefs = useStored(RESORT_PREFS_KEY, parseResortPrefs, DEFAULT_RESORT_PREFS);
  const update = useCallback((patch: Partial<ResortPrefs>) => {
    persist(RESORT_PREFS_KEY, { ...readSnapshot(RESORT_PREFS_KEY, parseResortPrefs, DEFAULT_RESORT_PREFS), ...patch });
  }, []);
  const setOrder = useCallback((state: string, ids: string[]) => {
    const current = readSnapshot(RESORT_PREFS_KEY, parseResortPrefs, DEFAULT_RESORT_PREFS);
    persist(RESORT_PREFS_KEY, { ...current, order: { ...current.order, [state]: ids } });
  }, []);
  return { prefs, update, setOrder };
}

// --- How each page was left ---------------------------------------------------

const ALERT_SORTS: readonly AlertSort[] = ["recent", "severity", "distance"];

export interface AlertsSort {
  sort: AlertSort;
  ascending: boolean;
}

const DEFAULT_ALERTS_SORT: AlertsSort = { sort: "recent", ascending: false };

function parseAlertsSort(value: unknown): AlertsSort {
  const v = (value ?? {}) as Record<string, unknown>;
  return {
    sort: ALERT_SORTS.includes(v.sort as AlertSort) ? (v.sort as AlertSort) : "recent",
    ascending: v.ascending === true,
  };
}

/** The Alerts page's sort and its direction. */
export function useAlertsSort() {
  const value = useStored(PREF_KEYS.alertsSort, parseAlertsSort, DEFAULT_ALERTS_SORT);
  const setSort = useCallback((next: AlertsSort) => persist(PREF_KEYS.alertsSort, next), []);
  return { ...value, setSort };
}

export type ReportRadius = (typeof REPORT_RADIUS_OPTIONS)[number];

function parseReportRadius(value: unknown): ReportRadius {
  return REPORT_RADIUS_OPTIONS.includes(value as ReportRadius) ? (value as ReportRadius) : null;
}

/** The Reports page's radius around you, or null for everywhere. */
export function useReportsRadius() {
  const radius = useStored(PREF_KEYS.reportsRadius, parseReportRadius, null);
  const setRadius = useCallback((next: ReportRadius) => persist(PREF_KEYS.reportsRadius, next), []);
  return { radius, setRadius };
}

const SNOW_HEIGHTS = ["Base", "Mid", "Summit"] as const;
export type SnowHeight = (typeof SNOW_HEIGHTS)[number];

function parseSnowHeight(value: unknown): SnowHeight {
  return SNOW_HEIGHTS.includes(value as SnowHeight) ? (value as SnowHeight) : "Mid";
}

/** The height on the mountain the snow blend shows: the last one picked, for every resort. */
export function useSnowHeight() {
  const height = useStored(PREF_KEYS.snowHeight, parseSnowHeight, "Mid");
  const setHeight = useCallback((next: string) => persist(PREF_KEYS.snowHeight, parseSnowHeight(next)), []);
  return { height, setHeight };
}

export interface MapCamera {
  lat: number;
  lon: number;
  zoom: number;
  bearing: number;
  pitch: number;
}

const finite = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n);

export function parseMapCamera(value: unknown): MapCamera | null {
  const v = (value ?? {}) as Record<string, unknown>;
  if (![v.lat, v.lon, v.zoom, v.bearing, v.pitch].every(finite)) return null;
  const [lat, lon, zoom, bearing, pitch] = [v.lat, v.lon, v.zoom, v.bearing, v.pitch] as number[];
  if (Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
  return { lat, lon, zoom, bearing, pitch };
}

/** Where the map was left, or null if it never has been. */
export function readMapCamera(): MapCamera | null {
  return readSnapshot(PREF_KEYS.mapCamera, parseMapCamera, null);
}

/** Remember where the map is, rounded so a nudge doesn't store noise. */
export function saveMapCamera(camera: MapCamera): void {
  const round = (n: number, places: number) => Math.round(n * 10 ** places) / 10 ** places;
  const next: MapCamera = {
    lat: round(camera.lat, 5),
    lon: round(camera.lon, 5),
    zoom: round(camera.zoom, 2),
    bearing: round(camera.bearing, 1),
    pitch: round(camera.pitch, 1),
  };
  const current = readMapCamera();
  if (current && (Object.keys(next) as (keyof MapCamera)[]).every((k) => current[k] === next[k])) return;
  persist(PREF_KEYS.mapCamera, next);
}

const EMPTY_LEGENDS: Record<string, boolean> = {};

function parseLegends(value: unknown): Record<string, boolean> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return EMPTY_LEGENDS;
  return Object.fromEntries(Object.entries(value).filter(([, open]) => typeof open === "boolean")) as Record<
    string,
    boolean
  >;
}

/** Whether the map legend `name` is open: as it was left, else `fallback`. */
export function useLegendOpen(name: string, fallback: boolean) {
  const legends = useStored(PREF_KEYS.mapLegends, parseLegends, EMPTY_LEGENDS);
  const open = legends[name] ?? fallback;
  const toggle = useCallback(() => {
    const current = readSnapshot(PREF_KEYS.mapLegends, parseLegends, EMPTY_LEGENDS);
    persist(PREF_KEYS.mapLegends, { ...current, [name]: !(current[name] ?? fallback) });
  }, [name, fallback]);
  return { open, toggle };
}

// --- Appearance ------------------------------------------------------------

export function readThemePreference(): ThemePreference {
  return readSnapshot(THEME_STORAGE_KEY, parseThemePreference, DEFAULT_THEME_PREFERENCE);
}

export function subscribeThemePreference(onChange: () => void): () => void {
  return subscriberFor(THEME_STORAGE_KEY)(onChange);
}

export function useThemePreference() {
  const preference = useStored(THEME_STORAGE_KEY, parseThemePreference, DEFAULT_THEME_PREFERENCE);
  const setPreference = useCallback((next: ThemePreference) => persist(THEME_STORAGE_KEY, next), []);
  return { preference, setPreference };
}

// --- Seen alerts (not reactive; only the notifier reads it) ------------------
// Per device, never synced: see synced-prefs.ts.

/** null until a baseline has been recorded in this browser. */
function readSeen(key: string): string[] | null {
  const raw = readRaw(key);
  if (raw === null) return null;
  try {
    const value: unknown = JSON.parse(raw);
    return Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : null;
  } catch {
    return null;
  }
}

function writeSeen(key: string, ids: string[]): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(ids));
  } catch {
    // Without storage every visit re-baselines, which is the safe failure.
  }
}

/** Warnings this browser has already announced (or saw at its baseline). */
export const readSeenAlerts = () => readSeen(SEEN_ALERTS_KEY);
export const writeSeenAlerts = (ids: string[]) => writeSeen(SEEN_ALERTS_KEY, ids);

/** Road closures and laws this browser has already announced, by COtrip id. */
export const readSeenRoads = () => readSeen(SEEN_ROADS_KEY);
export const writeSeenRoads = (ids: string[]) => writeSeen(SEEN_ROADS_KEY, ids);

/**
 * Forget which road closures and laws were announced, so the next poll only
 * records a baseline. For switching road alerts on: roads are only polled
 * while they're on, so the old record may be weeks stale.
 */
export function clearSeenRoads(): void {
  store(SEEN_ROADS_KEY, null);
}
