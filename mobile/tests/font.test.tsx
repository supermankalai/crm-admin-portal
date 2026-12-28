import fs from "fs";
import path from "path";
import { render, screen } from "@testing-library/react-native";
import { Platform, StyleSheet } from "react-native";
import appConfig from "../app.config";
import { FONT_FAMILY, Text } from "@/components/text";

const SRC = path.join(__dirname, "../src");

function tsxFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    return e.isDirectory() ? tsxFiles(p) : p.endsWith(".tsx") ? [p] : [];
  });
}

describe("Plus Jakarta Sans", () => {
  it("Text draws in Plus Jakarta Sans and keeps the caller's style", async () => {
    await render(<Text style={{ color: "red" }}>Hi</Text>);
    const style = StyleSheet.flatten(screen.getByText("Hi").props.style);
    expect(style).toEqual(expect.objectContaining({ fontFamily: FONT_FAMILY, color: "red" }));
    // Android: the family the expo-font plugin registers; iOS: the name inside the font files.
    expect(FONT_FAMILY).toBe(Platform.OS === "ios" ? "Plus Jakarta Sans" : "PlusJakartaSans");
  });

  it("no screen imports Text straight from react-native", () => {
    const offenders = tsxFiles(SRC)
      .filter((f) => !f.endsWith(path.join("components", "text.tsx")))
      .filter((f) => {
        const src = fs.readFileSync(f, "utf8");
        return [...src.matchAll(/import\s*\{([^}]*)\}\s*from\s*"react-native"/g)].some((m) =>
          m[1]
            .split(",")
            .map((n) => n.trim())
            .includes("Text")
        );
      })
      .map((f) => path.relative(SRC, f));
    expect(offenders).toEqual([]);
  });

  it("every TextInput uses the app font", () => {
    const missing: string[] = [];
    for (const f of tsxFiles(SRC)) {
      for (const m of fs.readFileSync(f, "utf8").matchAll(/<TextInput\b[\s\S]*?\/>/g)) if (!/APP_FONT/.test(m[0])) missing.push(path.relative(SRC, f));
    }
    expect(missing).toEqual([]);
  });

  it("the font files are embedded with their weights", () => {
    const plugins = (appConfig({ config: {} } as never).plugins ?? []) as unknown[];
    const font = plugins.find((p) => Array.isArray(p) && p[0] === "expo-font") as [string, { android: { fonts: { fontFamily: string; fontDefinitions: { path: string; weight: number }[] }[] } }] | undefined;
    expect(font).toBeDefined();
    const family = font![1].android.fonts[0];
    expect(family.fontFamily).toBe("PlusJakartaSans");
    expect(family.fontDefinitions.map((d) => d.weight)).toEqual([400, 500, 600, 700, 800]);
    for (const d of family.fontDefinitions) expect([d.path, fs.existsSync(path.join(__dirname, "..", d.path))]).toEqual([d.path, true]);
  });
});
