import { describe, expect, it } from "vitest";
import { decideAccess } from "./access";
import { DEV_LOGIN_PATH, devLoginAllowed, devLoginEnabled } from "./dev-login";

const dev = { NODE_ENV: "development", OUTSIDE_DEV_LOGIN: "1" };

describe("devLoginEnabled", () => {
  it("needs next dev and the opt-in both", () => {
    expect(devLoginEnabled(dev)).toBe(true);
    expect(devLoginEnabled({ NODE_ENV: "development" })).toBe(false);
    expect(devLoginEnabled({ NODE_ENV: "development", OUTSIDE_DEV_LOGIN: "true" })).toBe(false);
    expect(devLoginEnabled({ NODE_ENV: "production", OUTSIDE_DEV_LOGIN: "1" })).toBe(false);
    expect(devLoginEnabled({ NODE_ENV: "test", OUTSIDE_DEV_LOGIN: "1" })).toBe(false);
    expect(devLoginEnabled({ OUTSIDE_DEV_LOGIN: "1" })).toBe(false);
  });
});

describe("devLoginAllowed", () => {
  it("only from this Mac", () => {
    expect(devLoginAllowed(dev, { via: "local" })).toBe(true);
    expect(devLoginAllowed(dev, { via: "tailnet", login: "someone@example.com" })).toBe(false);
    expect(devLoginAllowed(dev, { via: "tailnet", login: null })).toBe(false);
    expect(devLoginAllowed(dev, { via: "other" })).toBe(false);
  });

  it("never in production, even from this Mac", () => {
    expect(devLoginAllowed({ NODE_ENV: "production", OUTSIDE_DEV_LOGIN: "1" }, { via: "local" })).toBe(false);
  });
});

describe("decideAccess for /dev-login", () => {
  const req = { method: "GET", pathname: DEV_LOGIN_PATH, search: "", signedIn: false };

  it("lets it through signed out when offered", () => {
    expect(decideAccess({ ...req, devLogin: true })).toEqual({ kind: "allow" });
  });

  it("sends it to sign in like any page when not offered", () => {
    expect(decideAccess(req)).toEqual({ kind: "redirect", to: `/login?next=${encodeURIComponent(DEV_LOGIN_PATH)}` });
    expect(decideAccess({ ...req, devLogin: false }).kind).toBe("redirect");
  });

  it("opens nothing else", () => {
    expect(decideAccess({ ...req, pathname: "/api/resort-conditions", devLogin: true })).toEqual({ kind: "deny" });
    expect(decideAccess({ ...req, pathname: "/dev-login/x", devLogin: true }).kind).toBe("redirect");
  });
});
