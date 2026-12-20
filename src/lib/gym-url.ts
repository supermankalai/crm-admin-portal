/**
 * Where a gym's pages live (docs/superpowers/specs/2026-12-20-gym-subdomains-design.md).
 *
 * With NEXT_PUBLIC_GYM_DOMAIN set (production: "aatralx.com"), each gym is served from
 * https://<slug>.<domain>/ and src/proxy.ts maps that host onto the internal /g/<slug> routes.
 * Without it (development, tests) gyms stay at /g/<slug>/…
 *
 * NEXT_PUBLIC_ is read literally so Next.js inlines it into client bundles at build time.
 */
function domain(): string | null {
  const value = (process.env.NEXT_PUBLIC_GYM_DOMAIN ?? "").trim().toLowerCase();
  return value || null;
}

export function gymDomain(): string | null {
  return domain();
}

/** Prefix for links between pages of the gym being viewed: "" on its own subdomain. */
export function gymBase(slug: string): string {
  return domain() ? "" : `/g/${slug}`;
}

/** The gym's home page, as a link from one of its own pages. */
export function gymHome(slug: string): string {
  return domain() ? "/" : `/g/${slug}`;
}

/**
 * A gym page as a full address: for links to another gym and for emails. Without a gym domain,
 * `appOrigin` + /g/<slug> (pass "" for a path on the same site).
 */
export function gymUrl(slug: string, path: string, appOrigin: string): string {
  const d = domain();
  return d ? `https://${slug}.${d}${path}` : `${appOrigin}/g/${slug}${path}`;
}

/** The gym's public join page ("Book your free trial"), the link gyms share with clients. */
export function gymJoinUrl(slug: string, appOrigin: string): string {
  const d = domain();
  return d ? `https://${slug}.${d}/join` : `${appOrigin}/join/${slug}`;
}

/** Cookie domain shared by the main site and every gym subdomain, e.g. ".aatralx.com". */
export function sharedCookieDomain(): string | undefined {
  const d = domain();
  return d ? `.${d}` : undefined;
}
