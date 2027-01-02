// Imported by next.config.ts, so relative imports only (no "@/…" aliases).
import { RESERVED_SLUGS } from "../../packages/shared/src/domain/slug";

/**
 * Serves <slug>.<domain> from the internal routes (docs/superpowers/specs/2026-12-20-gym-subdomains-design.md).
 *
 * src/proxy.ts decides redirects (old /g links, shared pages); these config rewrites do the
 * host → path mapping, because a rewrite returned by the proxy is compared with Next's own
 * address and, behind nginx's HTTPS, treated as an external URL. Config rewrites are always
 * internal. Keep the excluded paths in step with the proxy's matcher.
 */
export type HostRewrite = { source: string; has: { type: "host"; value: string }[]; destination: string };

const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Host pattern for a gym subdomain; captures `slug`. Reserved names (www, mail, gympilot…) never match. */
export function gymHostPattern(domain: string): string {
  const reserved = [...RESERVED_SLUGS].map(escapeRegex).join("|");
  return `(?!(?:${reserved})\\.)(?<slug>[a-z0-9][a-z0-9-]{1,46}[a-z0-9])\\.${escapeRegex(domain)}`;
}

/**
 * Paths the catch-all leaves alone: API, build files, devices and icons, built-in food photos (shared with the main
 * site as they are), and paths already rewritten — rewrites chain, so without g/ and join/ here
 * /join → /join/<gym> would be rewritten again to /g/<gym>/join/<gym>.
 */
const PASS_THROUGH = "api/|_next/|iclock/|brand/|foods/|favicon\\.ico$|icon\\.png$|apple-icon\\.png$|g/|g$|join/|join$";

export function gymHostRewrites(domain: string | null | undefined): HostRewrite[] {
  if (!domain) return [];
  const has = [{ type: "host" as const, value: gymHostPattern(domain.toLowerCase()) }];
  return [
    { source: "/", has, destination: "/g/:slug" },
    { source: "/join", has, destination: "/join/:slug" },
    { source: `/:path((?!${PASS_THROUGH}).+)`, has, destination: "/g/:slug/:path" },
  ];
}
