import { describe, expect, it } from "vitest";
import { decideAccess, isPublicPath, loginUrl, safeNext } from "./access";

const req = (pathname: string, opts: { method?: string; search?: string; signedIn?: boolean } = {}) =>
  decideAccess({ method: opts.method ?? "GET", pathname, search: opts.search ?? "", signedIn: opts.signedIn ?? false });

describe("decideAccess", () => {
  it("sends a signed-out page visit to the login page, remembering where it was going", () => {
    expect(req("/")).toEqual({ kind: "redirect", to: "/login" });
    expect(req("/alerts", { search: "?id=1" })).toEqual({ kind: "redirect", to: "/login?next=%2Falerts%3Fid%3D1" });
    expect(req("/no-such-page")).toEqual({ kind: "redirect", to: "/login?next=%2Fno-such-page" });
  });

  it("refuses signed-out data, files and Server Actions", () => {
    expect(req("/api/alerts")).toEqual({ kind: "deny" });
    expect(req("/api/mrms/1/2/3/4")).toEqual({ kind: "deny" });
    expect(req("/map-worker")).toEqual({ kind: "deny" });
    expect(req("/sw.js")).toEqual({ kind: "deny" });
    expect(req("/resorts.json")).toEqual({ kind: "deny" });
    expect(req("/", { method: "POST" })).toEqual({ kind: "deny" });
    expect(req("/account", { method: "POST" })).toEqual({ kind: "deny" });
  });

  it("lets a signed-out visitor reach the login page and its actions", () => {
    expect(req("/login")).toEqual({ kind: "allow" });
    expect(req("/login", { method: "POST" })).toEqual({ kind: "allow" });
    expect(req("/manifest.webmanifest")).toEqual({ kind: "allow" });
    expect(req("/icon/small")).toEqual({ kind: "allow" });
    expect(req("/apple-icon")).toEqual({ kind: "allow" });
  });

  it("doesn't treat look-alike paths as public", () => {
    expect(req("/login/x")).toEqual({ kind: "redirect", to: "/login" });
    expect(req("/iconography")).not.toEqual({ kind: "allow" });
    expect(req("/api/login")).toEqual({ kind: "deny" });
  });

  it("lets a signed-in visitor everywhere, and out of the login page", () => {
    expect(req("/api/alerts", { signedIn: true })).toEqual({ kind: "allow" });
    expect(req("/", { method: "POST", signedIn: true })).toEqual({ kind: "allow" });
    expect(req("/login", { signedIn: true })).toEqual({ kind: "redirect", to: "/" });
    expect(req("/login", { signedIn: true, search: "?next=%2Fsettings" })).toEqual({ kind: "redirect", to: "/settings" });
    expect(req("/login", { method: "POST", signedIn: true })).toEqual({ kind: "allow" });
  });
});

describe("safeNext", () => {
  it("keeps paths on this site", () => {
    expect(safeNext("/alerts?x=1")).toBe("/alerts?x=1");
  });
  it("drops anything that could leave the site or loop", () => {
    for (const bad of [null, "", "https://evil.example", "//evil.example", "/\\evil.example", "evil", "/login", "/login?next=/", "/a\nb"]) {
      expect(safeNext(bad)).toBe("/");
    }
  });
  it("builds the login address", () => {
    expect(loginUrl("/")).toBe("/login");
    expect(loginUrl("//evil.example")).toBe("/login");
  });
});

describe("isPublicPath", () => {
  it("is only the login page and its icons", () => {
    expect(isPublicPath("/login")).toBe(true);
    expect(isPublicPath("/icon/large")).toBe(true);
    expect(isPublicPath("/")).toBe(false);
    expect(isPublicPath("/account")).toBe(false);
  });
});
