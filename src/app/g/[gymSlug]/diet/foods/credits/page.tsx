import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { Panel } from "@/components/panel";
import { BUILTIN_FOODS, builtinPhotoPath, creditSourceUrl } from "@/domain/diet";
import { gymBase } from "@/lib/gym-url";
import { requireGymAccess } from "@/server/tenant";
import { FoodThumb } from "../../diet-shared";

export const metadata: Metadata = { title: "Food photo credits" };

/** Who took each built-in food photo, under which licence (the licences require this). */
export default async function FoodCreditsPage({ params }: { params: Promise<{ gymSlug: string }> }) {
  const ctx = await requireGymAccess((await params).gymSlug);
  return (
    <>
      <Link href={`${gymBase(ctx.gym.slug)}/diet/foods`} className="mb-3 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" aria-hidden /> Food library
      </Link>
      <PageHeader title="Food photo credits" description="The built-in food photos are from Wikimedia Commons. Each is used under the licence shown; follow the link for the original." />
      <Panel body="flush">
        <ul className="divide-y">
          {BUILTIN_FOODS.map((f) => (
            <li key={f.key} className="flex items-center gap-3 px-4 py-2.5">
              <FoodThumb src={builtinPhotoPath(f.key)} name={f.name} className="size-10" />
              <div className="min-w-0 flex-1">
                <div className="text-sm font-medium">{f.name}</div>
                <div className="truncate text-xs text-muted-foreground">
                  {f.credit.author}, {f.credit.licence}
                </div>
              </div>
              <a href={creditSourceUrl(f.credit.file)} target="_blank" rel="noopener noreferrer" className="shrink-0 text-xs underline underline-offset-2 hover:text-foreground">
                Original
              </a>
            </li>
          ))}
        </ul>
      </Panel>
    </>
  );
}
