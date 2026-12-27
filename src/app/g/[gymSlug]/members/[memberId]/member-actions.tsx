"use client";

import { gymBase } from "@/lib/gym-url";
import { useRef, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Camera, Loader2, MoreHorizontal, Pencil, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { deleteMemberAction, uploadMemberPhotoAction } from "../actions";

export function MemberActions({
  gymSlug,
  memberId,
  memberName,
  canEdit,
  canDelete,
  canUploadPhoto,
}: {
  gymSlug: string;
  memberId: string;
  memberName: string;
  canEdit: boolean;
  canDelete: boolean;
  canUploadPhoto: boolean;
}) {
  const router = useRouter();
  const fileInput = useRef<HTMLInputElement>(null);
  const [uploading, startUpload] = useTransition();

  const onFile = (file: File | undefined) => {
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) {
      toast.error("Images must be 2 MB or smaller.");
      return;
    }
    const data = new FormData();
    data.set("memberId", memberId);
    data.set("file", file);
    startUpload(async () => {
      const result = await uploadMemberPhotoAction(gymSlug, data);
      if (result.ok) {
        toast.success("Photo updated.");
        router.refresh();
      } else toast.error(result.error);
      if (fileInput.current) fileInput.current.value = "";
    });
  };

  // Edit stays a button; the photo and delete sit in a "More" menu, as on the redesign canvas.
  return (
    <div className="flex flex-wrap gap-2">
      {canEdit && (
        <Button asChild variant="outline">
          <Link href={`${gymBase(gymSlug)}/members/${memberId}/edit`}>
            <Pencil aria-hidden /> Edit
          </Link>
        </Button>
      )}
      {canUploadPhoto && <input ref={fileInput} type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" id="member-photo" tabIndex={-1} onChange={(e) => onFile(e.target.files?.[0])} />}
      {(canUploadPhoto || canDelete) && (
        <ConfirmDialog
          title={`Delete ${memberName}?`}
          description="The member is removed from lists and can no longer check in. Their payment and attendance history is kept for your records."
          confirmLabel="Delete member"
          trigger={(open) => (
            <DropdownMenu modal={false}>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" size="icon" className="size-10 rounded-full" aria-label="More actions" disabled={uploading}>
                  {uploading ? <Loader2 className="animate-spin" aria-hidden /> : <MoreHorizontal aria-hidden />}
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-48">
                {canUploadPhoto && (
                  <DropdownMenuItem onSelect={() => fileInput.current?.click()}>
                    <Camera aria-hidden /> Change photo
                  </DropdownMenuItem>
                )}
                {canDelete && (
                  <DropdownMenuItem variant="destructive" onSelect={open}>
                    <Trash2 aria-hidden /> Delete member
                  </DropdownMenuItem>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
          onConfirm={async () => {
            const result = await deleteMemberAction(gymSlug, { memberId });
            if (!result.ok) {
              toast.error(result.error);
              return false;
            }
            toast.success(`${memberName} was deleted.`);
            router.push(`${gymBase(gymSlug)}/members`);
            return true;
          }}
        />
      )}
    </div>
  );
}
