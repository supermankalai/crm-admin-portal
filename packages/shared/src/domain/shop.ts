/** Gym shop rules: categories, order statuses, limits and cart line checks. */

export const SHOP_CATEGORIES = ["SUPPLEMENTS", "APPAREL", "ACCESSORIES", "DRINKS_SNACKS", "OTHER"] as const;
export type ShopCategory = (typeof SHOP_CATEGORIES)[number];
export const SHOP_CATEGORY_LABELS: Record<ShopCategory, string> = {
  SUPPLEMENTS: "Supplements",
  APPAREL: "Apparel",
  ACCESSORIES: "Accessories",
  DRINKS_SNACKS: "Drinks & snacks",
  OTHER: "Other",
};

export const SHOP_ORDER_STATUSES = ["PLACED", "READY", "COLLECTED", "CANCELLED"] as const;
export type ShopOrderStatus = (typeof SHOP_ORDER_STATUSES)[number];
export const SHOP_STATUS_LABELS: Record<ShopOrderStatus, string> = {
  PLACED: "Order placed",
  READY: "Ready to collect",
  COLLECTED: "Collected",
  CANCELLED: "Cancelled",
};

export const SHOP_LIMITS = { maxLines: 20, maxQty: 20, maxNote: 300, maxOpenOrders: 5, maxOptions: 10, firstOrderNumber: 1001 } as const;

export type ShopActor = "MEMBER" | "STAFF";

const TRANSITIONS: Record<ShopActor, ReadonlyArray<`${ShopOrderStatus}>${ShopOrderStatus}`>> = {
  STAFF: ["PLACED>READY", "READY>COLLECTED", "PLACED>CANCELLED", "READY>CANCELLED"],
  MEMBER: ["PLACED>CANCELLED"],
};

export function canTransition(from: ShopOrderStatus, to: ShopOrderStatus, by: ShopActor): boolean {
  return TRANSITIONS[by].includes(`${from}>${to}`);
}

export function orderTotal(lines: { unitPriceMinor: number; quantity: number }[]): number {
  return lines.reduce((sum, l) => sum + l.unitPriceMinor * l.quantity, 0);
}

export type ShopLineProblem = "gone" | "hidden" | "out_of_stock" | "option_needed" | "option_invalid";

export const SHOP_LINE_PROBLEM_TEXT: Record<ShopLineProblem, string> = {
  gone: "No longer sold",
  hidden: "Not available right now",
  out_of_stock: "Out of stock",
  option_needed: "Choose an option",
  option_invalid: "That option isn't available",
};

export function lineProblem(
  product: { isVisible: boolean; inStock: boolean; deletedAt: Date | null; options: string[] } | null,
  option: string | null,
): ShopLineProblem | null {
  if (!product || product.deletedAt) return "gone";
  if (!product.isVisible) return "hidden";
  if (!product.inStock) return "out_of_stock";
  if (product.options.length > 0 && option === null) return "option_needed";
  if (option !== null && !product.options.includes(option)) return "option_invalid";
  return null;
}
