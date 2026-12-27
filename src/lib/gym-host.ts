import { RESERVED_SLUGS, SLUG_PATTERN } from "@fitcrm/shared/domain/slug";

/**
 * Host-based routing for gym subdomains (docs/superpowers/specs/2026-12-20-gym-subdomains-design.md).
 * Pure, so src/proxy.ts stays thin and this is unit tested.
 */

/** Top-level pages that belong to the main site, never to a gym subdomain. */
export const SHARED_PATHS = ["/login", "/signup", "/invite", "/app", "/admin", "/account", "/select-gym", "/privacy", "/terms", "/delete-account", "/meta", "/pay", "/about", "/help", "/demo"] as const;

/** Public per-gym pages outside /g: /<page>/<slug> on the main site, /<page> on the gym's subdomain. */
export const GYM_PUBLIC_PATHS = ["/join"] as const;

export type HostRoute = { kind: "next" } | { kind: "redirect"; url: string } | { kind: "rewrite"; pathname: string };

type Input = {
  host: string | null;
  pathname: string;
  search: string;
  /** NEXT_PUBLIC_GYM_DOMAIN, e.g. "aatralx.com"; null = gyms live at /g/<slug>. */
  domain: string | null;
  /** The main site's host name, from APP_URL, e.g. "gympilot.aatralx.com". */
  mainHost: string;
  protocol: string;
};

const GYM_PATH = /^\/g\/([^/]+)(\/.*)?$/;
const PUBLIC_PATH = new RegExp(`^(${GYM_PUBLIC_PATHS.join("|")})(?:/([^/]+))?(/.*)?$`);

export function routeGymHost({ host, pathname, search, domain, mainHost, protocol }: Input): HostRoute {
  if (!domain || !host) return { kind: "next" };
  const name = host.toLowerCase().replace(/:\d+$/, "");
  const gymOrigin = (slug: string) => `${protocol}//${slug}.${domain}`;
  const gymPath = GYM_PATH.exec(pathname);
  const publicPath = PUBLIC_PATH.exec(pathname);

  if (name === mainHost) {
    if (publicPath?.[2]) return { kind: "redirect", url: `${gymOrigin(publicPath[2].toLowerCase())}${publicPath[1]}${publicPath[3] ?? ""}${search}` };
    if (!gymPath) return { kind: "next" };
    return { kind: "redirect", url: `${gymOrigin(gymPath[1].toLowerCase())}${gymPath[2] ?? "/"}${search}` };
  }

  const suffix = `.${domain}`;
  if (!name.endsWith(suffix)) return { kind: "next" };
  const slug = name.slice(0, -suffix.length);
  if (!SLUG_PATTERN.test(slug) || RESERVED_SLUGS.has(slug)) return { kind: "next" };

  if (gymPath) {
    return { kind: "redirect", url: `${gymOrigin(gymPath[1].toLowerCase())}${gymPath[2] ?? "/"}${search}` };
  }
  if (publicPath) {
    if (publicPath[2]) return { kind: "redirect", url: `${gymOrigin(publicPath[2].toLowerCase())}${publicPath[1]}${publicPath[3] ?? ""}${search}` };
    return { kind: "rewrite", pathname: `${publicPath[1]}/${slug}` };
  }
  if (SHARED_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`))) {
    return { kind: "redirect", url: `${protocol}//${mainHost}${pathname}${search}` };
  }
  return { kind: "rewrite", pathname: pathname === "/" ? `/g/${slug}` : `/g/${slug}${pathname}` };
}
