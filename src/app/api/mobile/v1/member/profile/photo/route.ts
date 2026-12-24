import { api } from "@fitcrm/shared/api/contract";
import { mobileRoute } from "@/server/mobile/route";
import { uploadOwnPhoto } from "@/server/services/member-profile";

export const POST = mobileRoute(api.memberProfilePhoto, ({ auth, file, meta }) => uploadOwnPhoto(auth.member, file, meta));
