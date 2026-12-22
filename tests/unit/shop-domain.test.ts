import { describe, expect, it } from "vitest";
import { inclusiveTotals } from "@/domain/money";
import { SHOP_LIMITS, SHOP_ORDER_STATUSES, canTransition, lineProblem, orderTotal, type ShopOrderStatus } from "@/domain/shop";
import { cancelShopOrderSchema, collectShopOrderSchema, placeShopOrderSchema, shopProductSchema } from "@/lib/validation/shop";

describe("canTransition", () => {
  const allowed = new Set(["PLACED>READY>STAFF", "READY>COLLECTED>STAFF", "PLACED>CANCELLED>STAFF", "PLACED>CANCELLED>MEMBER", "READY>CANCELLED>STAFF"]);
  for (const from of SHOP_ORDER_STATUSES) {
    for (const to of SHOP_ORDER_STATUSES) {
      for (const by of ["MEMBER", "STAFF"] as const) {
        const key = `${from}>${to}>${by}`;
        it(`${key} is ${allowed.has(key) ? "allowed" : "refused"}`, () => {
          expect(canTransition(from as ShopOrderStatus, to as ShopOrderStatus, by)).toBe(allowed.has(key));
        });
      }
    }
  }
});

describe("orderTotal and inclusiveTotals", () => {
  it("sums lines", () => {
    expect(orderTotal([{ unitPriceMinor: 250, quantity: 2 }, { unitPriceMinor: 99, quantity: 1 }])).toBe(599);
  });
  it("takes tax out of an inclusive total", () => {
    expect(inclusiveTotals(1000, 1800)).toEqual({ subtotalMinor: 847, taxMinor: 153, totalMinor: 1000 });
    expect(inclusiveTotals(1000, 0)).toEqual({ subtotalMinor: 1000, taxMinor: 0, totalMinor: 1000 });
  });
});

describe("lineProblem", () => {
  const ok = { isVisible: true, inStock: true, deletedAt: null, options: [] as string[] };
  it("reports each problem", () => {
    expect(lineProblem(null, null)).toBe("gone");
    expect(lineProblem({ ...ok, deletedAt: new Date() }, null)).toBe("gone");
    expect(lineProblem({ ...ok, isVisible: false }, null)).toBe("hidden");
    expect(lineProblem({ ...ok, inStock: false }, null)).toBe("out_of_stock");
    expect(lineProblem({ ...ok, options: ["S", "M"] }, null)).toBe("option_needed");
    expect(lineProblem({ ...ok, options: ["S", "M"] }, "XL")).toBe("option_invalid");
    expect(lineProblem(ok, "S")).toBe("option_invalid");
    expect(lineProblem({ ...ok, options: ["S", "M"] }, "M")).toBeNull();
    expect(lineProblem(ok, null)).toBeNull();
  });
});

describe("shop schemas", () => {
  const product = { name: "Whey", category: "SUPPLEMENTS", priceMinor: 249900, options: ["Chocolate"], inStock: true, isVisible: true };
  it("accepts a valid product and trims the name", () => {
    const r = shopProductSchema.safeParse({ ...product, name: "  Whey  " });
    expect(r.success).toBe(true);
    expect(r.data?.name).toBe("Whey");
  });
  it("rejects bad products", () => {
    expect(shopProductSchema.safeParse({ ...product, name: "A" }).success).toBe(false);
    expect(shopProductSchema.safeParse({ ...product, options: Array.from({ length: 11 }, (_, i) => `O${i}`) }).success).toBe(false);
    expect(shopProductSchema.safeParse({ ...product, options: ["S", "S"] }).success).toBe(false);
    expect(shopProductSchema.safeParse({ ...product, priceMinor: 0 }).success).toBe(false);
    expect(shopProductSchema.safeParse({ ...product, priceMinor: 10_000_001 }).success).toBe(false);
  });
  const line = { productId: "p1", option: null, quantity: 1 };
  it("rejects bad orders", () => {
    expect(placeShopOrderSchema.safeParse({ lines: [line] }).success).toBe(true);
    expect(placeShopOrderSchema.safeParse({ lines: [] }).success).toBe(false);
    expect(placeShopOrderSchema.safeParse({ lines: [{ ...line, quantity: 0 }] }).success).toBe(false);
    expect(placeShopOrderSchema.safeParse({ lines: [{ ...line, quantity: 21 }] }).success).toBe(false);
    expect(placeShopOrderSchema.safeParse({ lines: Array.from({ length: SHOP_LIMITS.maxLines + 1 }, (_, i) => ({ ...line, productId: `p${i}` })) }).success).toBe(false);
    expect(placeShopOrderSchema.safeParse({ lines: [line], note: "x".repeat(301) }).success).toBe(false);
  });
  it("collect and cancel", () => {
    expect(collectShopOrderSchema.safeParse({ orderId: "o1", method: "TRANSFER" }).success).toBe(true);
    expect(collectShopOrderSchema.safeParse({ orderId: "o1", method: "UPI" }).success).toBe(false);
    expect(cancelShopOrderSchema.safeParse({ orderId: "o1", reason: "x".repeat(201) }).success).toBe(false);
  });
});
