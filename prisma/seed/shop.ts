import type { PrismaClient } from "@/generated/prisma/client";
import { GYMS } from "./config";
import { at, id } from "./lib";

/**
 * Gym shop (docs/SHOP.md): a handful of products per gym (one hidden, one out of stock) and three
 * orders — placed, ready and cancelled — so the shop screens and the isolation tests have data in
 * every gym. Collected orders come from real use: they need an invoice and a payment.
 */
const PRODUCTS = [
  { name: "Whey Protein 1 kg", category: "SUPPLEMENTS", priceMinor: 249900, options: ["Chocolate", "Vanilla"] },
  { name: "Creatine 250 g", category: "SUPPLEMENTS", priceMinor: 99900, options: [] },
  { name: "Gym T-shirt", category: "APPAREL", priceMinor: 59900, options: ["S", "M", "L", "XL"] },
  { name: "Shaker bottle", category: "ACCESSORIES", priceMinor: 34900, options: [], inStock: false },
  { name: "Protein bar", category: "DRINKS_SNACKS", priceMinor: 9900, options: [] },
  { name: "Lifting straps", category: "ACCESSORIES", priceMinor: 44900, options: [], isVisible: false },
] as const;

export async function seedShop(db: PrismaClient) {
  for (const spec of GYMS) {
    const gym = await db.gym.findUniqueOrThrow({ where: { slug: spec.slug }, select: { id: true, currency: true } });
    const gymId = gym.id;
    const products = PRODUCTS.map((p, i) => ({
      id: id(), gymId, name: p.name, category: p.category, priceMinor: p.priceMinor, currency: gym.currency, options: [...p.options],
      inStock: "inStock" in p ? p.inStock : true, isVisible: "isVisible" in p ? p.isVisible : true, sortOrder: i,
    }));
    await db.shopProduct.createMany({ data: products });

    const members = await db.member.findMany({ where: { gymId, deletedAt: null, prospect: false }, orderBy: { memberNumber: "asc" }, take: 3, select: { id: true } });
    const desk = await db.staffMember.findFirstOrThrow({ where: { gymId, role: { in: ["FRONT_DESK", "OWNER"] } }, orderBy: { role: "desc" }, select: { id: true } });
    const orders = [
      { status: "PLACED", product: products[0], option: "Chocolate", qty: 1, placedAt: at(0, 9) },
      { status: "READY", product: products[2], option: "M", qty: 2, placedAt: at(-1, 18), readyAt: at(0, 8) },
      { status: "CANCELLED", product: products[1], option: null, qty: 1, placedAt: at(-3, 10), cancelledAt: at(-3, 12) },
    ] as const;
    for (const [i, o] of orders.entries()) {
      const member = members[i % members.length];
      if (!member) continue;
      const orderId = id();
      const total = o.product.priceMinor * o.qty;
      await db.shopOrder.create({
        data: {
          id: orderId, gymId, number: 1001 + i, memberId: member.id, status: o.status, totalMinor: total, currency: gym.currency, placedAt: o.placedAt,
          readyAt: "readyAt" in o ? o.readyAt : null, handledById: o.status === "PLACED" ? null : desk.id,
          cancelledAt: "cancelledAt" in o ? o.cancelledAt : null, cancelledBy: o.status === "CANCELLED" ? "STAFF" : null,
          cancelReason: o.status === "CANCELLED" ? "Sold out, sorry. New stock next week." : null,
          items: { create: [{ productId: o.product.id, name: o.product.name, option: o.option, unitPriceMinor: o.product.priceMinor, quantity: o.qty, lineTotalMinor: total }] },
        },
      });
    }
    await db.gymCounter.create({ data: { gymId, key: "shopOrder", value: orders.length } });
  }
}
