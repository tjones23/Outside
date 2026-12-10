"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { fetchFeed, isFresh, loadFeed, msUntilStale, peekFeed, subscribeFeed, type FeedEntry } from "@/lib/feed-cache";
import { intervalPolicy, type FeedPolicy } from "@/lib/feed-policies";

/**
 * Poll one `/api/*` route while the page is open, through the shared feed
 * cache (`lib/feed-cache.ts`).
 *
 * - `policy` says how long a response stays current (also the poll
 *   interval), how long an older one may be shown while refreshing, and
 *   whether it's kept on the device — see `lib/feed-policies.ts`. A plain
 *   number is a poll interval with in-memory caching only.
 * - A current copy is used as is: opening the same place again, or a second
 *   component asking for the same URL, makes no request. An out-of-date but
 *   still usable copy is shown at once while the new one loads.
 * - `url === null` switches the feed off (no requests, no data).
 * - Data is keyed by URL, so switching products never shows the previous
 *   product's data under the new name — unless `keepPrevious` is set, which
 *   suits a feed where the old data is still true, just incomplete (reports
 *   for 3 days while 5 are loading).
 * - `whenHidden: false` pauses polling in a background tab and catches up on
 *   return. The alerts feed keeps polling so notifications still fire.
 * - The last good data is kept through a failed poll; the error rides along.
 * - `refreshToken` changing forces an immediate poll (the Refresh button).
 */

export interface Feed<T> {
  data: T | null;
  error: string | null;
  loading: boolean;
  /** Unix ms the data shown was received. */
  updatedAt: number | null;
}

interface Status {
  key: string | null;
  error: string | null;
  inFlight: boolean;
}

const NO_ENTRY = () => undefined;

export function usePoll<T>(
  url: string | null,
  policyOrInterval: FeedPolicy | number,
  options: { whenHidden: boolean; keepPrevious?: boolean; refreshToken: number },
): Feed<T> {
  const { whenHidden, keepPrevious = false, refreshToken } = options;
  const { freshMs, keepMs, persist } =
    typeof policyOrInterval === "number" ? intervalPolicy(policyOrInterval) : policyOrInterval;

  const [status, setStatus] = useState<Status>({ key: null, error: null, inFlight: false });
  const [last, setLast] = useState<{ url: string; data: unknown } | null>(null);
  const tokenRef = useRef(refreshToken);

  const subscribe = useCallback((onChange: () => void) => (url ? subscribeFeed(url, onChange) : () => {}), [url]);
  const entry = useSyncExternalStore(
    subscribe,
    useCallback(() => (url ? peekFeed<T>(url) : undefined), [url]),
    NO_ENTRY,
  );

  useEffect(() => {
    if (!url) return;
    const policy: FeedPolicy = { freshMs, keepMs, persist };
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const forced = tokenRef.current !== refreshToken;
    tokenRef.current = refreshToken;

    const remember = (e: FeedEntry | undefined) => {
      if (e && !cancelled) setLast({ url, data: e.data });
    };
    const unsubscribe = subscribeFeed(url, () => remember(peekFeed(url)));

    const schedule = (ms: number) => {
      clearTimeout(timer);
      timer = setTimeout(() => void check(false), ms);
    };

    const check = async (force: boolean) => {
      clearTimeout(timer);
      const held = await loadFeed(url, policy);
      if (cancelled) return;
      remember(held);
      if (!force && held && isFresh(held, policy, Date.now())) {
        setStatus((s) => (s.key === url && !s.inFlight ? s : { key: url, error: null, inFlight: false }));
        schedule(msUntilStale(held, policy, Date.now()));
        return;
      }
      // A background tab waits; `onVisible` catches up.
      if (!force && !whenHidden && document.hidden) return;
      setStatus((s) => ({ key: url, error: s.key === url ? s.error : null, inFlight: true }));
      try {
        await fetchFeed(url, policy);
        if (cancelled) return;
        setStatus({ key: url, error: null, inFlight: false });
      } catch (error) {
        if (cancelled) return;
        setStatus({ key: url, error: (error as Error).message, inFlight: false });
      }
      schedule(policy.freshMs);
    };

    const onVisible = () => {
      if (!document.hidden) void check(false);
    };

    const first = setTimeout(() => void check(forced), 0);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      cancelled = true;
      clearTimeout(first);
      clearTimeout(timer);
      unsubscribe();
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [url, freshMs, keepMs, persist, whenHidden, refreshToken]);

  if (!url) return { data: null, error: null, loading: false, updatedAt: null };
  const current = status.key === url;
  const previous = keepPrevious && last ? (last.data as T) : null;
  return {
    data: entry ? entry.data : previous,
    error: current ? status.error : null,
    loading: current ? status.inFlight : !entry,
    updatedAt: entry ? entry.at : null,
  };
}
