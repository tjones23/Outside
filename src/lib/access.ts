/**
 * Who gets past the proxy (src/proxy.ts). Outside is sign-in only: without a
 * live session the one thing a visitor can do is open /login and sign in (or,
 * from the tailnet, make an account there).
 *
 * Kept free of Next and the database so it's tested on its own.
 */

import { DEV_LOGIN_PATH } from "./dev-login";

export const LOGIN_PATH = "/login";

/**
 * Reachable signed out: the login page (its Server Actions post to it too)
 * and what the browser fetches to show it — the tab icon and the manifest.
 * Next's own scripts and fonts (`/_next/static`) never reach the proxy.
 */
export function isPublicPath(pathname: string): boolean {
  if (pathname === LOGIN_PATH) return true;
  if (pathname === "/manifest.webmanifest" || pathname === "/favicon.ico") return true;
  // app/icon.tsx serves /icon/small and /icon/large; app/apple-icon.tsx, /apple-icon.
  return /^\/(icon|apple-icon)(\/[\w-]+)?$/.test(pathname);
}

/**
 * Where to go after signing in: a path on this site, or the map. Anything
 * that could leave the site (`//evil.example`, `/\evil.example`, a full URL)
 * or loop back to the login page is dropped.
 */
export function safeNext(raw: string | null | undefined): string {
  if (!raw || !raw.startsWith("/") || raw.startsWith("//") || raw.startsWith("/\\")) return "/";
  if (/[\u0000-\u001f]/.test(raw)) return "/";
  const path = raw.split(/[?#]/)[0];
  if (path === LOGIN_PATH || path.startsWith(`${LOGIN_PATH}/`)) return "/";
  return raw;
}

export function loginUrl(next: string): string {
  const target = safeNext(next);
  return target === "/" ? LOGIN_PATH : `${LOGIN_PATH}?next=${encodeURIComponent(target)}`;
}

/** A browser opening a page — sent to sign in — rather than a fetch for data, which is refused outright. */
function isPageRequest(method: string, pathname: string): boolean {
  if (method !== "GET" && method !== "HEAD") return false;
  if (pathname.startsWith("/api/") || pathname === "/api" || pathname.startsWith("/map-worker")) return false;
  // Files (sw.js, resorts.json, …) aren't pages.
  return !/\.[a-z0-9]+$/i.test(pathname);
}

export type Access =
  | { kind: "allow" }
  /** To the login page, or out of it once signed in. */
  | { kind: "redirect"; to: string }
  /** 401: an API call, a Server Action or a file, signed out. */
  | { kind: "deny" };

export function decideAccess(req: {
  method: string;
  pathname: string;
  search: string;
  signedIn: boolean;
  /** Whether this server offers /dev-login (lib/dev-login.ts); it's let through signed out only then. */
  devLogin?: boolean;
}): Access {
  const { method, pathname, search, signedIn, devLogin = false } = req;
  if (devLogin && pathname === DEV_LOGIN_PATH) return { kind: "allow" };
  if (pathname === LOGIN_PATH && signedIn && (method === "GET" || method === "HEAD")) {
    return { kind: "redirect", to: safeNext(new URLSearchParams(search).get("next")) };
  }
  if (signedIn || isPublicPath(pathname)) return { kind: "allow" };
  if (isPageRequest(method, pathname)) return { kind: "redirect", to: loginUrl(pathname + search) };
  return { kind: "deny" };
}
