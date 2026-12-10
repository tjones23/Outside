import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchFeed, isFresh, isUsable, loadFeed, msUntilStale, peekFeed, subscribeFeed } from "./feed-cache";
import type { FeedPolicy } from "./feed-policies";

const policy: FeedPolicy = { freshMs: 10_000, keepMs: 60_000, persist: false };

describe("freshness", () => {
  const entry = { data: null, at: 1_000_000 };

  it("is current inside freshMs, usable inside keepMs, gone after", () => {
    expect(isFresh(entry, policy, entry.at + 9_999)).toBe(true);
    expect(isFresh(entry, policy, entry.at + 10_000)).toBe(false);
    expect(isUsable(entry, policy, entry.at + 59_999)).toBe(true);
    expect(isUsable(entry, policy, entry.at + 60_000)).toBe(false);
  });

  it("counts down to stale and stops at zero", () => {
    expect(msUntilStale(entry, policy, entry.at + 4_000)).toBe(6_000);
    expect(msUntilStale(entry, policy, entry.at + 20_000)).toBe(0);
  });

  it("never drops a copy that's still fresh, whatever keepMs says", () => {
    expect(isUsable(entry, { ...policy, keepMs: 0 }, entry.at + 5_000)).toBe(true);
  });
});

describe("fetchFeed", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("joins a request already under way and shares the result", async () => {
    const fetchMock = vi.fn(async () => Response.json({ n: 1 }));
    vi.stubGlobal("fetch", fetchMock);
    const heard = vi.fn();
    const unsubscribe = subscribeFeed("/api/a", heard);

    const [a, b] = await Promise.all([fetchFeed("/api/a", policy), fetchFeed("/api/a", policy)]);
    unsubscribe();

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(a).toBe(b);
    expect(peekFeed("/api/a")?.data).toEqual({ n: 1 });
    expect(heard).toHaveBeenCalledTimes(1);
  });

  it("keeps the last good copy through a failure", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ n: 2 })));
    await fetchFeed("/api/b", policy);
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ error: "Upstream down." }, { status: 502 })));

    await expect(fetchFeed("/api/b", policy)).rejects.toThrow("Upstream down.");
    expect(peekFeed("/api/b")?.data).toEqual({ n: 2 });
  });

  it("says plainly when the server can't be reached", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new TypeError("fetch failed"))));
    await expect(fetchFeed("/api/c", policy)).rejects.toThrow("Can't reach the Outside server.");
  });
});

describe("loadFeed", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("serves a usable copy from memory and drops one that's too old", async () => {
    vi.useFakeTimers({ now: 5_000_000 });
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ n: 3 })));
    await fetchFeed("/api/d", policy);

    vi.setSystemTime(5_000_000 + 30_000);
    expect((await loadFeed("/api/d", policy))?.data).toEqual({ n: 3 });

    vi.setSystemTime(5_000_000 + 61_000);
    expect(await loadFeed("/api/d", policy)).toBeUndefined();
    expect(peekFeed("/api/d")).toBeUndefined();
  });
});
