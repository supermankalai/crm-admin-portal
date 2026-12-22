import { redirect } from "next/navigation";
import { gymBase } from "@/lib/gym-url";

export default async function ShopPage({ params }: { params: Promise<{ gymSlug: string }> }) {
  redirect(`${gymBase((await params).gymSlug)}/shop/orders`);
}
