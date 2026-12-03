import type { RequestSource } from "./request-source";

/**
 * A way in without a passkey, for trying the app on this Mac where a passkey
 * prompt can't be shown (an embedded browser, an automated one). Opening
 * /dev-login signs in as the `dev` account of the development database.
 *
 * It takes all three: `next dev` (so the accounts are the development ones,
 * never the real ones), `OUTSIDE_DEV_LOGIN=1` set on purpose, and a request
 * from this Mac itself — not the tailnet, not Funnel, not anything proxied.
 * Short of any one, the path is a 404 like any other.
 *
 * Kept free of Next and the database so it's tested on its own.
 */

export const DEV_LOGIN_PATH = "/dev-login";
export const DEV_USERNAME = "dev";

type Env = Partial<Record<"NODE_ENV" | "OUTSIDE_DEV_LOGIN", string | undefined>>;

/** Whether this server offers the dev login at all: `next dev`, opted in. */
export function devLoginEnabled(env: Env): boolean {
  return env.NODE_ENV === "development" && env.OUTSIDE_DEV_LOGIN === "1";
}

/** Whether this request may use it: offered, and from this Mac. */
export function devLoginAllowed(env: Env, source: RequestSource): boolean {
  return devLoginEnabled(env) && source.via === "local";
}
