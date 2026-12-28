import fs from "fs";
import path from "path";

/**
 * Screens and components draw with the theme's named colours (bg-page, text-ink…, useTheme,
 * useBrand), never fixed greys, white or hex values, which would stay light in Dark (or the
 * other way round). Live video, the clip player and the full-screen progress photo are always dark,
 * and the drawn member avatar is a picture, so they may keep fixed colours.
 */
const ROOT = path.join(__dirname, "..");

const ALLOW = ["src/app/live/[kind]/[sessionId].tsx", "src/components/live-join.tsx", "src/components/studio/clip-player.tsx", "src/app/(app)/progress/photo.tsx", "src/components/home/avatar.tsx"];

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

describe("theme colours only", () => {
  it("restyled screens and components use no fixed colours", () => {
    const hits: string[] = [];
    for (const file of [...files("src/app"), ...files("src/components")]) {
      if (ALLOW.includes(file)) continue;
      fs.readFileSync(path.join(ROOT, file), "utf8")
        .split(/\r?\n/)
        .forEach((line, i) => {
          // Old helpers kept until the old colour system is removed.
          if (line.includes("// @deprecated")) return;
          for (const rule of RULES) {
            const m = rule.re.exec(line);
            if (m) hits.push(`${file}:${i + 1} ${rule.name}: ${m[0]}`);
          }
        });
    }
    expect(hits).toEqual([]);
  });

  it("allow list only names real paths", () => {
    for (const p of ALLOW) expect([p, fs.existsSync(path.join(ROOT, p))]).toEqual([p, true]);
  });
});
