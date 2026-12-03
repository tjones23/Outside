import { NextResponse, type NextRequest } from "next/server";
import { safeNext } from "@/lib/access";
import { DEV_USERNAME, devLoginAllowed } from "@/lib/dev-login";
import { newToken } from "@/lib/tokens";
import { createSession, createUser, findUserByName, pruneExpired } from "@/server/accounts";
import { requestInfo, setSessionCookie } from "@/server/auth";
import { accountsDb } from "@/server/context";

/**
 * GET /dev-login[?next=/path]: signs this browser in as the development
 * database's `dev` account, making it the first time, then goes on to `next`.
 * Only on `next dev` with OUTSIDE_DEV_LOGIN=1, from this Mac; see
 * lib/dev-login.ts. Anywhere else it's a plain 404.
 */
export async function GET(request: NextRequest) {
  const info = await requestInfo();
  if (!devLoginAllowed(process.env, info.source)) {
    return new NextResponse("Not Found", { status: 404, headers: { "Cache-Control": "no-store" } });
  }

  const db = accountsDb();
  const now = Date.now();
  const userId = findUserByName(db, DEV_USERNAME)?.id ?? createUser(db, DEV_USERNAME, newToken(), null, now);
  pruneExpired(db, now);
  await setSessionCookie(createSession(db, userId, info.userAgent, now), info.https);

  const next = safeNext(request.nextUrl.searchParams.get("next"));
  const response = NextResponse.redirect(new URL(next, info.relyingParty.origin), 303);
  response.headers.set("Cache-Control", "no-store");
  return response;
}
