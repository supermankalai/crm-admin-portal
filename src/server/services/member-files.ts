import "server-only";
import { getStorage } from "@/server/storage";
import { inMember, type MemberContext } from "@/server/tenant/member";

/** Files a member may see in the app: their gym's logo and shop product photos (RLS: member_read_gym_logo, member_read_product_photo). */
export async function readMemberVisibleFile(ctx: MemberContext, fileId: string) {
  const asset = await inMember(ctx, (tx) => tx.fileAsset.findFirst({ where: { id: fileId, kind: { in: ["GYM_LOGO", "PRODUCT_PHOTO"] } }, select: { storageKey: true, mimeType: true } }));
  if (!asset) return null;
  return { mimeType: asset.mimeType, bytes: await getStorage().get(asset.storageKey) };
}
