import type { NextConfig } from "next";
import { gymHostRewrites } from "./src/lib/gym-rewrites";

const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  // Camera, microphone and screen sharing on this site only (QR check-in, live calls).
  { key: "Permissions-Policy", value: "camera=(self), microphone=(self), display-capture=(self), geolocation=(), payment=()" },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  // HSTS is only meaningful over HTTPS; enable it in production deployments.
  ...(process.env.NODE_ENV === "production"
    ? [{ key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" }]
    : []),
];

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // E2E tests run their own dev server with a separate build dir, so they can run while
  // `npm run dev` is also running.
  distDir: process.env.NEXT_DIST_DIR || ".next",
  poweredByHeader: false,
  // Lets phones/PCs on the LAN open the dev server by IP (e.g. http://192.168.1.5:3000).
  // Dev-only; ignored by production builds.
  allowedDevOrigins: ["192.168.1.5", "192.168.*.*", "10.*.*.*"],
  serverExternalPackages: ["@node-rs/argon2", "pg"],
  // Images are capped at 2 MB and expense bill photos/PDFs at 5 MB by the upload validators;
  // leave room for multipart overhead.
  experimental: { serverActions: { bodySizeLimit: "5300kb" } },
  // Gym subdomains: <gym>.aatralx.com → /g/<gym> (src/lib/gym-rewrites.ts). Redirects stay in src/proxy.ts.
  async rewrites() {
    return { beforeFiles: gymHostRewrites(process.env.NEXT_PUBLIC_GYM_DOMAIN), afterFiles: [], fallback: [] };
  },
  async headers() {
    return [
      { source: "/:path*", headers: securityHeaders },
      // Meta's WhatsApp sign-up popup reports back to the page that opened it; "same-origin" cuts
      // that link. Only this page allows it (a later rule for the same header wins).
      { source: "/meta/whatsapp", headers: [{ key: "Cross-Origin-Opener-Policy", value: "same-origin-allow-popups" }] },
    ];
  },
};

export default nextConfig;
