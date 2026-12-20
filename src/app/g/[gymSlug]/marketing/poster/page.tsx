import { gymJoinUrl } from "@/lib/gym-url";
import type { Metadata } from "next";
import QRCode from "qrcode";
import { AccessDenied } from "@/components/access-denied";
import { getEnv } from "@/server/env";
import { marketingAvailable } from "@/server/services/marketing/shared";
import { hasPermission, requireGymAccess } from "@/server/tenant";
import { PrintButton } from "./print-button";

export const metadata: Metadata = { title: "Free trial poster" };

/** A4 poster for the front desk: the gym's name, "Book your free trial" and a QR code to the join page. */
export default async function PosterPage({ params }: { params: Promise<{ gymSlug: string }> }) {
  const ctx = await requireGymAccess((await params).gymSlug);
  if (!hasPermission(ctx, "marketing.manage") || !marketingAvailable(ctx)) return <AccessDenied what="the poster" />;
  const url = `${gymJoinUrl(ctx.gym.slug, getEnv().APP_URL.replace(/\/$/, ""))}?c=poster`;
  // SVG from our own URL (no user input), so it is safe to inline.
  const qr = await QRCode.toString(url, { type: "svg", margin: 1 });
  const shown = url.replace(/^https?:\/\//, "").replace(/\?c=poster$/, "");

  return (
    <div className="mx-auto flex max-w-[180mm] flex-col items-center gap-8 bg-white p-10 text-center text-black print:p-0">
      <PrintButton />
      <p className="text-3xl font-semibold">{ctx.gym.name}</p>
      <h1 className="text-6xl font-extrabold leading-tight">Book your free trial</h1>
      <p className="text-2xl">Scan with your phone camera</p>
      <div className="w-[110mm] max-w-full" dangerouslySetInnerHTML={{ __html: qr }} />
      <p className="text-xl">or visit {shown}</p>
    </div>
  );
}
