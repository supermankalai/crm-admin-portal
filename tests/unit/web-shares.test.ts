import { describe, expect, it } from "vitest";
import { foldShares } from "@/domain/shares";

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
});
