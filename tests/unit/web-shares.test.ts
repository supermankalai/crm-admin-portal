import { describe, expect, it } from "vitest";
import { foldedAway, foldShares } from "@/domain/shares";

const part = (key: string, value: number) => ({ key, label: key[0].toUpperCase() + key.slice(1), value });

describe("foldShares", () => {
  it("orders parts by size and drops empty ones", () => {
    expect(foldShares([part("walkin", 9), part("instagram", 31), part("phone", 0), part("facebook", 12)]).map((p) => p.key)).toEqual(["instagram", "facebook", "walkin"]);
  });

  it("keeps up to five parts as they are", () => {
    const five = [part("a", 5), part("b", 4), part("c", 3), part("d", 2), part("e", 1)];
    expect(foldShares(five)).toEqual(five);
  });

  it("folds the smallest parts into Other beyond five", () => {
    const r = foldShares([part("a", 31), part("b", 12), part("c", 9), part("d", 7), part("e", 5), part("f", 2)]);
    expect(r.map((p) => [p.key, p.value])).toEqual([
      ["a", 31],
      ["b", 12],
      ["c", 9],
      ["d", 7],
      ["other", 7],
    ]);
    expect(r[4].label).toBe("Other");
  });

  it("adds into an existing Other part rather than repeating it", () => {
    const r = foldShares([part("a", 10), part("other", 6), part("b", 5), part("c", 4), part("d", 3), part("e", 1)]);
    expect(r.filter((p) => p.key === "other")).toEqual([{ key: "other", label: "Other", value: 7 }]);
    expect(r.at(-1)?.key).toBe("other");
    expect(r).toHaveLength(5);
  });

  it("treats the data's own OTHER key (lead sources, payment methods) as the Other part", () => {
    const r = foldShares([part("a", 10), { key: "OTHER", label: "Other", value: 6 }, part("b", 5), part("c", 4), part("d", 3), part("e", 1)]);
    expect(r.filter((p) => p.label === "Other")).toEqual([{ key: "other", label: "Other", value: 7 }]);
    expect(r.at(-1)?.key).toBe("other");
  });

  it("puts an OTHER part last even when nothing folds", () => {
    expect(foldShares([{ key: "OTHER", label: "Other", value: 9 }, part("a", 3)]).map((p) => p.key)).toEqual(["a", "other"]);
  });
});

describe("foldedAway", () => {
  it("lists the parts that went into Other, biggest first", () => {
    const r = foldedAway([part("a", 31), part("f", 2), part("b", 12), part("c", 9), part("d", 7), part("e", 5)]);
    expect(r.map((p) => [p.key, p.value])).toEqual([
      ["e", 5],
      ["f", 2],
    ]);
  });

  it("is empty when nothing folds, and never lists an existing Other part", () => {
    expect(foldedAway([part("a", 1), part("other", 4)])).toEqual([]);
    expect(foldedAway([part("a", 9), part("b", 8), part("c", 7), part("d", 6), part("e", 5), { key: "OTHER", label: "Other", value: 4 }]).map((p) => p.key)).toEqual(["e"]);
  });
});
