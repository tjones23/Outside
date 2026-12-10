import type { FeedPolicy } from "./feed-policies";

/**
 * The browser's copy of each `/api/*` feed, keyed by URL, shared by every
 * component on the page (see `usePoll`).
 *
 * - In memory for the life of the page, so a place or resort opened again —
 *   or two panels asking for the same URL — reuse one response.
 * - For a feed whose policy says `persist`, also in IndexedDB, so it
 *   survives a reload. IndexedDB rather than localStorage because the blend
 *   and forecast run to tens of KB each, and localStorage's few MB are where
 *   the saved places and settings live.
 * - One request per URL at a time: a second asker joins the first.
 *
 * A stored copy is tagged with the build that wrote it and ignored by any
 * other build, so a deploy that changes a feed's shape can't hand a page
 * data it doesn't understand.
 *
 * Every storage call is wrapped: IndexedDB is missing or throws in some
 * private-browsing modes, and a cache is never worth breaking a page.
 */

export interface FeedEntry<T = unknown> {
  data: T;
  /** Unix ms the browser received it. */
  at: number;
}

/** Current: no need to ask again yet. */
export function isFresh(entry: FeedEntry, policy: FeedPolicy, now: number): boolean {
  return now - entry.at < policy.freshMs;
}

/** Still worth showing while a newer copy loads. */
export function isUsable(entry: FeedEntry, policy: FeedPolicy, now: number): boolean {
  return now - entry.at < Math.max(policy.keepMs, policy.freshMs);
}

/** Ms until `entry` goes out of date; 0 if it already has. */
export function msUntilStale(entry: FeedEntry, policy: FeedPolicy, now: number): number {
  return Math.max(0, entry.at + policy.freshMs - now);
}

// ---------------------------------------------------------------------------
// Memory

const memory = new Map<string, FeedEntry>();
const listeners = new Map<string, Set<() => void>>();
const inflight = new Map<string, Promise<FeedEntry>>();

export function peekFeed<T>(url: string): FeedEntry<T> | undefined {
  return memory.get(url) as FeedEntry<T> | undefined;
}

/** Called whenever `url`'s entry changes, from any component. */
export function subscribeFeed(url: string, onChange: () => void): () => void {
  let set = listeners.get(url);
  if (!set) listeners.set(url, (set = new Set()));
  set.add(onChange);
  return () => {
    set.delete(onChange);
    if (set.size === 0) listeners.delete(url);
  };
}

function setMemory(url: string, entry: FeedEntry | undefined): void {
  if (entry) memory.set(url, entry);
  else memory.delete(url);
  listeners.get(url)?.forEach((f) => f());
}

// ---------------------------------------------------------------------------
// IndexedDB

const DB_NAME = "outside-feeds";
const STORE = "feeds";
const BUILD = process.env.OUTSIDE_BUILD ?? "dev";

interface Stored extends FeedEntry {
  build: string;
  /** Unix ms past which it's no use to anyone; pruned on open. */
  expires: number;
}

let db: Promise<IDBDatabase | null> | null = null;

function openDb(): Promise<IDBDatabase | null> {
  db ??= new Promise<IDBDatabase | null>((resolve) => {
    try {
      if (typeof indexedDB === "undefined") return resolve(null);
      const request = indexedDB.open(DB_NAME, 1);
      request.onupgradeneeded = () => request.result.createObjectStore(STORE);
      request.onsuccess = () => {
        const opened = request.result;
        prune(opened);
        resolve(opened);
      };
      request.onerror = () => resolve(null);
      request.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return db;
}

/** Drop whatever has expired or was written by another build. */
function prune(database: IDBDatabase): void {
  try {
    const now = Date.now();
    const cursor = database.transaction(STORE, "readwrite").objectStore(STORE).openCursor();
    cursor.onsuccess = () => {
      const c = cursor.result;
      if (!c) return;
      const value = c.value as Partial<Stored> | undefined;
      if (!value || value.build !== BUILD || typeof value.expires !== "number" || value.expires < now) c.delete();
      c.continue();
    };
  } catch {
    // Best effort.
  }
}

async function readStored(url: string): Promise<FeedEntry | undefined> {
  const database = await openDb();
  if (!database) return undefined;
  return new Promise((resolve) => {
    try {
      const request = database.transaction(STORE, "readonly").objectStore(STORE).get(url);
      request.onsuccess = () => {
        const value = request.result as Stored | undefined;
        resolve(value && value.build === BUILD && typeof value.at === "number" ? { data: value.data, at: value.at } : undefined);
      };
      request.onerror = () => resolve(undefined);
    } catch {
      resolve(undefined);
    }
  });
}

async function writeStored(url: string, entry: FeedEntry, policy: FeedPolicy): Promise<void> {
  const database = await openDb();
  if (!database) return;
  try {
    const value: Stored = { ...entry, build: BUILD, expires: entry.at + Math.max(policy.keepMs, policy.freshMs) };
    database.transaction(STORE, "readwrite").objectStore(STORE).put(value, url);
  } catch {
    // Quota or a closed database: the memory copy still serves this page.
  }
}

// ---------------------------------------------------------------------------
// Reading and fetching

/**
 * The best copy on hand that's still usable: memory first, then (for a
 * persisted feed) IndexedDB, which is promoted to memory. Anything too old
 * is dropped.
 */
export async function loadFeed<T>(url: string, policy: FeedPolicy): Promise<FeedEntry<T> | undefined> {
  const now = Date.now();
  const held = memory.get(url);
  if (held) {
    if (isUsable(held, policy, now)) return held as FeedEntry<T>;
    setMemory(url, undefined);
  }
  if (!policy.persist) return undefined;
  const stored = await readStored(url);
  // Something may have fetched it while IndexedDB was answering.
  const newer = memory.get(url);
  if (newer) return newer as FeedEntry<T>;
  if (!stored || !isUsable(stored, policy, Date.now())) return undefined;
  setMemory(url, stored);
  return stored as FeedEntry<T>;
}

async function readError(response: Response): Promise<string> {
  try {
    const body = (await response.json()) as { error?: unknown };
    if (typeof body.error === "string") return body.error;
  } catch {
    // Not JSON — fall through.
  }
  return `The server answered ${response.status}.`;
}

/**
 * Ask the server for `url`, joining a request already under way. The new
 * copy goes to memory (and storage) and to every subscriber. Rejects with a
 * readable message; the copy on hand is left alone.
 */
export function fetchFeed<T>(url: string, policy: FeedPolicy): Promise<FeedEntry<T>> {
  const pending = inflight.get(url);
  if (pending) return pending as Promise<FeedEntry<T>>;
  const request = (async () => {
    try {
      const response = await fetch(url, { cache: "no-store" });
      if (!response.ok) throw new Error(await readError(response));
      const entry: FeedEntry = { data: await response.json(), at: Date.now() };
      setMemory(url, entry);
      if (policy.persist) void writeStored(url, entry, policy);
      return entry;
    } catch (error) {
      throw new Error(error instanceof TypeError ? "Can't reach the Outside server." : (error as Error).message);
    } finally {
      inflight.delete(url);
    }
  })();
  inflight.set(url, request);
  return request as Promise<FeedEntry<T>>;
}
