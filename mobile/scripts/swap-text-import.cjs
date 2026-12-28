/**
 * One-off codemod: every file under src/ that imports `Text` from "react-native" imports it from
 * "@/components/text" instead (the app font). Safe to run again: files already switched are left
 * alone. Usage: node scripts/swap-text-import.cjs
 */
const fs = require("fs");
const path = require("path");

const SRC = path.join(__dirname, "..", "src");
const SKIP = path.join(SRC, "components", "text.tsx");
const IMPORT = /import\s*\{([^}]*)\}\s*from\s*"react-native";/;

function files(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    return e.isDirectory() ? files(p) : p.endsWith(".tsx") ? [p] : [];
  });
}

let changed = 0;
for (const file of files(SRC)) {
  if (file === SKIP) continue;
  const src = fs.readFileSync(file, "utf8");
  const m = IMPORT.exec(src);
  if (!m) continue;
  const names = m[1]
    .split(",")
    .map((n) => n.trim())
    .filter(Boolean);
  if (!names.includes("Text")) continue;
  const rest = names.filter((n) => n !== "Text");
  const nl = src.includes("\r\n") ? "\r\n" : "\n";
  const replacement = (rest.length ? `import { ${rest.join(", ")} } from "react-native";${nl}` : "") + `import { Text } from "@/components/text";`;
  fs.writeFileSync(file, src.replace(m[0], replacement));
  changed++;
}
console.log(`switched ${changed} files`);
