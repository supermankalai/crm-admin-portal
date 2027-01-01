import { readdirSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { GYM_PUBLIC_PATHS, routeGymHost, SHARED_PATHS } from "@/lib/gym-host";
import { gymHostPattern, gymHostRewrites } from "@/lib/gym-rewrites";
import { gymBase, gymHome, gymJoinUrl, gymUrl, sharedCookieDomain } from "@/lib/gym-url";

const base = { domain: "aatralx.com", mainHost: "gympilot.aatralx.com", protocol: "https:", search: "" };
const route = (host: string | null, pathname: string, search = "") => routeGymHost({ ...base, host, pathname, search });

describe("routeGymHost", () => {
  it("leaves everything alone when no gym domain is configured", () => {
    expect(routeGymHost({ ...base, domain: null, host: "runandfit.aatralx.com", pathname: "/members" })).toEqual({ kind: "next" });
    expect(routeGymHost({ ...base, domain: null, host: "gympilot.aatralx.com", pathname: "/g/runandfit/members" })).toEqual({ kind: "next" });
  });

  it("sends old /g/<slug> links on the main site to the gym's own address", () => {
    expect(route("gympilot.aatralx.com", "/g/runandfit/marketing/meta", "?error=cancelled")).toEqual({
      kind: "redirect",
      url: "https://runandfit.aatralx.com/marketing/meta?error=cancelled",
    });
    expect(route("gympilot.aatralx.com", "/g/runandfit")).toEqual({ kind: "redirect", url: "https://runandfit.aatralx.com/" });
  });

  it("keeps main-site pages on the main site", () => {
    expect(route("gympilot.aatralx.com", "/login")).toEqual({ kind: "next" });
    expect(route("gympilot.aatralx.com", "/")).toEqual({ kind: "next" });
  });

  it("serves a gym's pages from its subdomain", () => {
    expect(route("runandfit.aatralx.com", "/")).toEqual({ kind: "rewrite", pathname: "/g/runandfit" });
    expect(route("runandfit.aatralx.com", "/marketing/meta/confirm")).toEqual({ kind: "rewrite", pathname: "/g/runandfit/marketing/meta/confirm" });
  });

  it("ignores the port and letter case of the host", () => {
    expect(route("RunAndFit.aatralx.com:443", "/members")).toEqual({ kind: "rewrite", pathname: "/g/runandfit/members" });
  });

  it("strips a /g/<same gym> prefix on the gym's own subdomain", () => {
    expect(route("runandfit.aatralx.com", "/g/runandfit/members/abc", "?tab=pt")).toEqual({ kind: "redirect", url: "https://runandfit.aatralx.com/members/abc?tab=pt" });
  });

  it("sends /g/<another gym> to that gym's subdomain", () => {
    expect(route("runandfit.aatralx.com", "/g/kalai/dashboard")).toEqual({ kind: "redirect", url: "https://kalai.aatralx.com/dashboard" });
  });

  it("sends shared pages from a gym subdomain to the main site", () => {
    expect(route("runandfit.aatralx.com", "/login", "?notice=signed-out")).toEqual({ kind: "redirect", url: "https://gympilot.aatralx.com/login?notice=signed-out" });
    expect(route("runandfit.aatralx.com", "/admin/gyms")).toEqual({ kind: "redirect", url: "https://gympilot.aatralx.com/admin/gyms" });
    expect(route("runandfit.aatralx.com", "/meta/deletion")).toEqual({ kind: "redirect", url: "https://gympilot.aatralx.com/meta/deletion" });
    expect(route("runandfit.aatralx.com", "/about")).toEqual({ kind: "redirect", url: "https://gympilot.aatralx.com/about" });
    expect(route("runandfit.aatralx.com", "/help")).toEqual({ kind: "redirect", url: "https://gympilot.aatralx.com/help" });
    expect(route("runandfit.aatralx.com", "/demo")).toEqual({ kind: "redirect", url: "https://gympilot.aatralx.com/demo" });
  });

  it("serves the gym's public join page at <gym>.<domain>/join", () => {
    expect(route("runandfit.aatralx.com", "/join", "?src=ig")).toEqual({ kind: "rewrite", pathname: "/join/runandfit" });
    expect(route("gympilot.aatralx.com", "/join/runandfit", "?c=poster")).toEqual({ kind: "redirect", url: "https://runandfit.aatralx.com/join?c=poster" });
    expect(route("runandfit.aatralx.com", "/join/kalai")).toEqual({ kind: "redirect", url: "https://kalai.aatralx.com/join" });
    expect(route("runandfit.aatralx.com", "/join/runandfit", "?src=fb")).toEqual({ kind: "redirect", url: "https://runandfit.aatralx.com/join?src=fb" });
  });

  it("does not treat a gym section that merely starts like a shared path as shared", () => {
    expect(route("runandfit.aatralx.com", "/loginx")).toEqual({ kind: "rewrite", pathname: "/g/runandfit/loginx" });
  });

  it("does not serve gyms on reserved names, other domains, nested subdomains or a missing host", () => {
    expect(route("www.aatralx.com", "/members")).toEqual({ kind: "next" });
    expect(route("mail.aatralx.com", "/")).toEqual({ kind: "next" });
    expect(route("runandfit.example.com", "/members")).toEqual({ kind: "next" });
    expect(route("a.b.aatralx.com", "/members")).toEqual({ kind: "next" });
    expect(route("aatralx.com", "/members")).toEqual({ kind: "next" });
    expect(route(null, "/members")).toEqual({ kind: "next" });
  });

  it("lists every top-level page folder as either a gym route or a shared page", () => {
    const appDir = path.resolve(__dirname, "../../src/app");
    const internal = new Set(["g", "api", "iclock"]);
    const top = readdirSync(appDir, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .flatMap((d) => (d.name.startsWith("(") ? readdirSync(path.join(appDir, d.name), { withFileTypes: true }).filter((c) => c.isDirectory()).map((c) => c.name) : [d.name]))
      .filter((name) => !internal.has(name));
    const known: readonly string[] = [...SHARED_PATHS, ...GYM_PUBLIC_PATHS];
    for (const name of top) expect(known, `/${name} must be in SHARED_PATHS or GYM_PUBLIC_PATHS`).toContain(`/${name}`);
  });
});

describe("gym links", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("uses /g/<slug> paths when no gym domain is configured", () => {
    vi.stubEnv("NEXT_PUBLIC_GYM_DOMAIN", "");
    expect(gymBase("runandfit")).toBe("/g/runandfit");
    expect(gymHome("runandfit")).toBe("/g/runandfit");
    expect(gymUrl("runandfit", "/dashboard", "https://gympilot.aatralx.com")).toBe("https://gympilot.aatralx.com/g/runandfit/dashboard");
    expect(gymUrl("runandfit", "/dashboard", "")).toBe("/g/runandfit/dashboard");
    expect(sharedCookieDomain()).toBeUndefined();
    expect(gymJoinUrl("runandfit", "https://gympilot.aatralx.com")).toBe("https://gympilot.aatralx.com/join/runandfit");
  });

  it("uses the gym's subdomain when a gym domain is configured", () => {
    vi.stubEnv("NEXT_PUBLIC_GYM_DOMAIN", "aatralx.com");
    expect(gymBase("runandfit")).toBe("");
    expect(gymHome("runandfit")).toBe("/");
    expect(gymUrl("runandfit", "/dashboard", "https://gympilot.aatralx.com")).toBe("https://runandfit.aatralx.com/dashboard");
    expect(gymUrl("runandfit", "/dashboard", "")).toBe("https://runandfit.aatralx.com/dashboard");
    expect(sharedCookieDomain()).toBe(".aatralx.com");
    expect(gymJoinUrl("runandfit", "https://gympilot.aatralx.com")).toBe("https://runandfit.aatralx.com/join");
  });
});

describe("gym host rewrites (next.config.ts)", () => {
  const host = (h: string) => new RegExp(`^${gymHostPattern("aatralx.com")}$`).exec(h)?.groups?.slug ?? null;

  it("adds no rewrites without a gym domain", () => {
    expect(gymHostRewrites(undefined)).toEqual([]);
    expect(gymHostRewrites("")).toEqual([]);
  });

  it("matches a gym subdomain and captures its slug", () => {
    expect(host("runandfit.aatralx.com")).toBe("runandfit");
    expect(host("run-and-fit2.aatralx.com")).toBe("run-and-fit2");
  });

  it("never matches the main site, the company site, reserved names, other domains or nested hosts", () => {
    for (const h of ["gympilot.aatralx.com", "aatralx.com", "www.aatralx.com", "mail.aatralx.com", "autodiscover.aatralx.com", "runandfit.example.com", "a.b.aatralx.com", "runandfit.aatralxxcom"]) {
      expect(host(h), h).toBeNull();
    }
  });

  it("maps the home page, the join page and everything else, but not the API, build files, devices or icons", () => {
    const [home, join, rest] = gymHostRewrites("aatralx.com");
    expect(home).toMatchObject({ source: "/", destination: "/g/:slug" });
    expect(join).toMatchObject({ source: "/join", destination: "/join/:slug" });
    const pattern = new RegExp(`^${/\(\(\?!.*\)\.\+\)/.exec(rest.source)![0].slice(1, -1)}$`);
    for (const p of ["marketing", "members/abc", "marketing/meta/confirm", "joinx", "diet/foods"]) expect(pattern.test(p), p).toBe(true);
    for (const p of ["api/meta/webhook", "_next/static/x.js", "iclock/cdata", "brand/gympilot-icon-256.png", "foods/idli.jpg", "favicon.ico", "icon.png", "apple-icon.png", "join", "join/kalai", "g/kalai", "g/kalai/marketing"]) expect(pattern.test(p), p).toBe(false);
  });
});

describe("page security rules (CSP)", () => {
  const csp = async (path: string) => {
    const { proxy } = await import("@/proxy");
    const { NextRequest } = await import("next/server");
    const res = proxy(new NextRequest(`https://gympilot.aatralx.com${path}`));
    return res.headers.get("Content-Security-Policy") ?? "";
  };

  it("lets only the WhatsApp connect page load Facebook's sign-up window", async () => {
    const wa = await csp("/meta/whatsapp?gym=kalai");
    expect(wa).toMatch(/script-src [^;]*https:\/\/connect\.facebook\.net/);
    expect(wa).toMatch(/frame-src [^;]*https:\/\/www\.facebook\.com/);
    expect(wa).toMatch(/connect-src [^;]*https:\/\/graph\.facebook\.com/);
    const login = await csp("/login");
    expect(login).not.toContain("facebook");
    expect(await csp("/meta/whatsapp-x")).not.toContain("facebook");
  });
});
