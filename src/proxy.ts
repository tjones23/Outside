import { NextResponse, type NextRequest } from "next/server";
import { decideAccess } from "@/lib/access";
import { devLoginEnabled } from "@/lib/dev-login";
import { relyingParty } from "@/lib/request-source";
import { contentSecurityPolicy, staticSecurityHeaders } from "@/lib/security-headers";
import { findSession, SESSION_COOKIE } from "@/server/accounts";
import { accountsDb } from "@/server/context";

/**
 * The sign-in gate, and security headers on every response.
 *
 * (In Next 16 this file is `proxy.ts`; `middleware.ts` is the deprecated name.
 * It runs on the Node.js runtime, in the server's own process, so it reads
 * the accounts database directly.)
 *
 * Outside is sign-in only. Without a live session a request may only reach
 * the login page — which is also where its Server Actions post — and the
 * icons it shows; any other page redirects there, and anything else (the
 * `/api` feeds, the map worker, files, other Server Actions) gets a 401. See
 * lib/access.ts. Server Actions still check the session themselves
 * (server/auth.ts) rather than trusting that this ran.
 */

/** A fresh nonce per request, so an injected script can't guess it. */
function makeNonce(): string {
  return Buffer.from(crypto.randomUUID()).toString("base64");
}

function signedIn(request: NextRequest): boolean {
  const token = request.cookies.get(SESSION_COOKIE)?.value;
  if (!token) return false;
  try {
    return findSession(accountsDb(), token, Date.now()) !== null;
  } catch (error) {
    // Fail closed: no database, no way in.
    console.error("[outside] session check failed:", error);
    return false;
  }
}

function withSecurityHeaders(response: NextResponse, csp: string): NextResponse {
  response.headers.set("Content-Security-Policy", csp);
  for (const [key, value] of Object.entries(staticSecurityHeaders())) {
    response.headers.set(key, value);
  }
  return response;
}

export function proxy(request: NextRequest) {
  const nonce = makeNonce();
  const csp = contentSecurityPolicy({
    nonce,
    isDev: process.env.NODE_ENV === "development",
  });

  const access = decideAccess({
    method: request.method,
    pathname: request.nextUrl.pathname,
    search: request.nextUrl.search,
    signedIn: signedIn(request),
    devLogin: devLoginEnabled(process.env),
  });

  if (access.kind === "redirect") {
    // On the address the browser used: behind `tailscale serve` this server's
    // own idea of its URL (http://127.0.0.1:3001) isn't the one it's on.
    const origin = relyingParty((name) => request.headers.get(name)).origin;
    const response = NextResponse.redirect(new URL(access.to, origin), 307);
    response.headers.set("Cache-Control", "no-store");
    return withSecurityHeaders(response, csp);
  }
  if (access.kind === "deny") {
    const response = NextResponse.json(
      { error: "Sign in to Outside first." },
      { status: 401, headers: { "Cache-Control": "no-store" } },
    );
    return withSecurityHeaders(response, csp);
  }

  // Pass the nonce through on the request so Next stamps it onto the script
  // tags it renders; without it the page's own bootstrap would be blocked.
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.set("Content-Security-Policy", csp);

  return withSecurityHeaders(NextResponse.next({ request: { headers: requestHeaders } }), csp);
}

export const config = {
  matcher: ["/((?!_next/static|_next/image).*)"],
};
