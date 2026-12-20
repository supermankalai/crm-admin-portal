# Gym subdomains: `<gym>.aatralx.com`

## Intent
Gym owners want their own address: `runandfit.aatralx.com` instead of
`gympilot.aatralx.com/g/runandfit/…`. The backend API must not change.

## Decisions (made with the product owner, 2026-12-20)
- Gym pages live at `https://<slug>.<NEXT_PUBLIC_GYM_DOMAIN>/<section>`, e.g. `runandfit.aatralx.com/marketing`.
- `gympilot.aatralx.com` stays the main site: login, signup, invites, admin, account, select-gym, join, legal pages, `/api`, `/iclock`.
- Shared sign-in: the session cookie is set on `.aatralx.com`, so one sign-in works on every gym subdomain.
- HTTPS: one Let's Encrypt wildcard certificate (`*.aatralx.com`), renewed through Cloudflare DNS.
- Meta is unchanged: the OAuth callback and webhook stay on `gympilot.aatralx.com`. The state cookie is shared on `.aatralx.com` so the callback can read it, then the owner is sent back to their subdomain.

## Approaches considered
1. **Host-based rewrite in `src/proxy.ts` (chosen).** The internal route stays `/g/[gymSlug]/…`; the proxy maps the host to the slug. No page, API or test moves.
2. Move pages to a `[host]` route segment. Rejected: touches every page and every test.
3. nginx rewrites. Rejected: client-side navigation and links would still need the app to know the host.

## Design
- `next.config.ts` rewrites from `src/lib/gym-rewrites.ts` map the host to the internal path (a rewrite returned by the proxy is treated as external behind nginx HTTPS, so the proxy only redirects).
- `src/lib/gym-host.ts` — pure `routeGymHost({ host, pathname, search, domain, mainHost, protocol })`:
  - main host, `/g/<slug>/<rest>` → 308 to `https://<slug>.<domain>/<rest>` (old links, emails, the Meta callback);
  - gym host, `/g/<same>/<rest>` → 308 to `/<rest>`; `/g/<other>/…` → that gym's host;
  - gym host, a shared path (`/login`, `/signup`, `/invite`, `/admin`, `/account`, `/select-gym`, `/join`, `/privacy`, `/terms`, `/meta`) → 308 to the main host, same path;
  - gym host, anything else → rewrite to `/g/<slug><path>`;
  - no domain configured, or any other host → unchanged.
- `src/lib/gym-url.ts` — `gymBase(slug)` (`""` on subdomains, `/g/<slug>` without), `gymHome(slug)`, `gymUrl(slug, path, appOrigin)` (absolute, for other gyms and emails), `sharedCookieDomain()`.
- Links inside gym pages use `gymBase`/`gymHome`; `revalidatePath` keeps internal `/g/…` paths. The gym switcher and emails use `gymUrl`.
- Reserved slugs gain mail and DNS names (`mail`, `autodiscover`, `autoconfig`, `cdn`, `blog`, …).
- nginx: a `*.aatralx.com` server block using the wildcard certificate; `aatralx.com`/`www` keep their own block.
- Config: `NEXT_PUBLIC_GYM_DOMAIN=aatralx.com` (unset in dev and tests = today's `/g/<slug>` behaviour).

## Left to the builder
Exact list of converted links; test layout; doc updates.
