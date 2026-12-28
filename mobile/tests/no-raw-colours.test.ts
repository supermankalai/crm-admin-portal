import fs from "fs";
import path from "path";

/**
 * Screens and components draw with the theme's named colours (bg-page, text-ink…, useTheme,
 * useBrand), never fixed greys, white or hex values, which would stay light in Dark (or the
 * other way round). Live video and the clip player are always dark, so they may keep fixed colours.
 */
const ROOT = path.join(__dirname, "..");

const ALLOW = ["src/app/live/[kind]/[sessionId].tsx", "src/components/live-join.tsx", "src/components/studio/clip-player.tsx"];

/** Not restyled yet (a path ending in "/" covers a folder). Each restyle task removes its own. */
const PENDING = [
  "src/app/(app)/more/announcements.tsx",
  "src/app/(app)/more/attendance.tsx",
  "src/app/(app)/more/delete-account.tsx",
  "src/app/(app)/more/devices.tsx",
  "src/app/(app)/more/invoice/",
  "src/app/(app)/more/notification-settings.tsx",
  "src/app/(app)/more/notifications.tsx",
  "src/app/(app)/more/password.tsx",
  "src/app/(app)/more/payments.tsx",
  "src/app/(app)/more/profile.tsx",
  "src/app/(app)/more/security.tsx",
  "src/app/(app)/more/shop/",
  "src/app/(app)/more/shop-orders.tsx",
  "src/app/(app)/more/shop-products/",
  "src/app/(app)/more/studio/",
  "src/app/(app)/dashboard.tsx",
  "src/app/(app)/members/",
  "src/app/(app)/classes/",
  "src/app/(app)/alerts.tsx",
  "src/app/(app)/followups.tsx",
  "src/components/follow-ups/",
  "src/app/(app)/home.tsx",
  "src/components/home/",
  "src/app/(app)/card/",
  "src/app/(app)/workouts.tsx",
  "src/app/(app)/progress/",
  "src/app/(app)/shop.tsx",
  "src/components/shop/",
  "src/components/studio/",
  "src/app/(app)/schedule.tsx",
  "src/app/(app)/clients/",
  "src/app/(app)/plans/",
  "src/app/(auth)/",
  "src/app/select-gym.tsx",
  "src/app/app/",
  "src/app/index.tsx",
];

const RULES: { name: string; re: RegExp }[] = [
  { name: "fixed colour class", re: /(?<![\w-])(?:active:)?(?:bg|text|border|divide)-(?:white|black|zinc|gray|neutral|slate|stone|red|amber|yellow|orange|green|emerald|lime|teal|cyan|sky|blue|indigo|violet|purple|pink|rose)(?:-\d{2,3})?(?![\w-])/ },
  { name: "hex colour", re: /["'`]#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})["'`]/ },
  { name: "old colour helper", re: /\b(?:onBrand|brandText|TOPICS|TONES|avatarColors|PAGE_BG|LIFT|statusBarStyle)\b/ },
  { name: "topic colour", re: /\btopic=/ },
  { name: "raw gym colour", re: /\{[^}]*\bbrand\b[^}]*\}\s*=\s*useBrand/ },
];

function files(dir: string): string[] {
  return fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true }).flatMap((e) => {
    const rel = `${dir}/${e.name}`;
    return e.isDirectory() ? files(rel) : rel.endsWith(".tsx") ? [rel] : [];
  });
}

const pending = (file: string) => PENDING.some((p) => (p.endsWith("/") ? file.startsWith(p) : file === p));

describe("theme colours only", () => {
  it("restyled screens and components use no fixed colours", () => {
    const hits: string[] = [];
    for (const file of [...files("src/app"), ...files("src/components")]) {
      if (ALLOW.includes(file) || pending(file)) continue;
      fs.readFileSync(path.join(ROOT, file), "utf8")
        .split(/\r?\n/)
        .forEach((line, i) => {
          // Old helpers kept for screens not restyled yet; removed with the old colour system.
          if (line.includes("// @deprecated")) return;
          for (const rule of RULES) {
            const m = rule.re.exec(line);
            if (m) hits.push(`${file}:${i + 1} ${rule.name}: ${m[0]}`);
          }
        });
    }
    expect(hits).toEqual([]);
  });

  it("pending list only names real paths", () => {
    for (const p of [...PENDING, ...ALLOW]) expect([p, fs.existsSync(path.join(ROOT, p))]).toEqual([p, true]);
  });
});
