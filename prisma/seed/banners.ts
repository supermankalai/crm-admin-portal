import type { PrismaClient } from "@/generated/prisma/client";
import { GYMS } from "./config";
import { id } from "./lib";

/** Home banners (docs/HOME_SCREEN.md): two designed banners per gym, one pointing at the shop. */
export async function seedBanners(db: PrismaClient) {
  for (const spec of GYMS) {
    const gym = await db.gym.findUniqueOrThrow({ where: { slug: spec.slug }, select: { id: true } });
    const owner = await db.staffMember.findFirstOrThrow({ where: { gymId: gym.id, role: "OWNER" }, select: { id: true } });
    await db.homeBanner.createMany({
      data: [
        { id: id(), gymId: gym.id, kind: "DESIGNED", theme: "BRAND", label: "Gym shop", title: "Protein and snacks at the desk", subtitle: "Order in the app, pay when you collect", action: "SHOP", sortOrder: 0, createdById: owner.id },
        { id: id(), gymId: gym.id, kind: "DESIGNED", theme: "DARK", label: "New year offer", title: "Renew for 12 months, get 1 month free", subtitle: "Ask at the front desk", action: "NONE", sortOrder: 1, createdById: owner.id },
      ],
    });
  }
}
