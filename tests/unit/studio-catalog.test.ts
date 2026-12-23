import { describe, expect, it } from "vitest";
import { clipFileStem, parseClipPath, pickFreeClips } from "@/server/services/studio/catalog";

describe("parseClipPath", () => {
  it("reads set, group and name from the folder path", () => {
    expect(parseClipPath("men/chest/Barbell Bench Press.mp4")).toEqual({ set: "MEN", group: "CHEST", name: "Barbell Bench Press" });
    expect(parseClipPath("girl/Abs/Crunch Floor (female).mp4")).toEqual({ set: "WOMEN", group: "ABS", name: "Crunch Floor (female)" });
    expect(parseClipPath("men\\Hips\\Lever Seated Hip Adduction.MP4")?.group).toBe("HIPS");
  });
  it("skips other files and unknown folders", () => {
    expect(parseClipPath("men/.DS_Store")).toBeNull();
    expect(parseClipPath(".DS_Store")).toBeNull();
    expect(parseClipPath("men/legs/x.mp4")).toBeNull();
    expect(parseClipPath("kids/chest/x.mp4")).toBeNull();
  });
});

describe("clipFileStem", () => {
  it("makes safe, distinct file names from odd clip names", () => {
    const a = clipFileStem({ set: "MEN", group: "CHEST", name: "Cable Lying Fly, Flat Bench Cable Fly" }, "1a2b3c4d5e6f");
    const b = clipFileStem({ set: "MEN", group: "CHEST", name: "Decline Dumbbell Bench Press (45 degree)" }, "9f8e7d6c5b4a");
    expect(a).toBe("men-chest-cable-lying-fly-flat-bench-cable-fly-1a2b3c4d");
    expect(b).toMatch(/^[a-z0-9-]+$/);
    expect(a).not.toBe(b);
  });
});

describe("pickFreeClips", () => {
  const clips = [
    { set: "MEN" as const, group: "CHEST" as const, name: "Chest Dips" },
    { set: "MEN" as const, group: "CHEST" as const, name: "Barbell Bench Press" },
    { set: "WOMEN" as const, group: "CHEST" as const, name: "Push-up" },
    { set: "MEN" as const, group: "BACK" as const, name: "Pull-up" },
  ];
  it("picks the first clip by name in each set and group", () => {
    expect(pickFreeClips(clips, {})).toEqual(new Set(["MEN/CHEST/Barbell Bench Press", "WOMEN/CHEST/Push-up", "MEN/BACK/Pull-up"]));
  });
  it("uses an override for its own set and group only", () => {
    expect(pickFreeClips(clips, { "MEN/CHEST": "Chest Dips" })).toEqual(new Set(["MEN/CHEST/Chest Dips", "WOMEN/CHEST/Push-up", "MEN/BACK/Pull-up"]));
  });
  it("ignores an override naming a clip that doesn't exist", () => {
    expect(pickFreeClips(clips, { "MEN/BACK": "Nope" }).has("MEN/BACK/Pull-up")).toBe(true);
  });
});
