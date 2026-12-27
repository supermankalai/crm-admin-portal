import { gymBase } from "@/lib/gym-url";
import { redirect } from "next/navigation";

/** The lead list moved onto the Leads page (`/marketing`); old links land there with the same filters. */
export default async function LeadsRedirect({ params, searchParams }: { params: Promise<{ gymSlug: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { gymSlug } = await params;
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(await searchParams)) {
    for (const v of Array.isArray(value) ? value : value === undefined ? [] : [value]) query.append(key, v);
  }
  const s = query.toString();
  redirect(`${gymBase(gymSlug)}/marketing${s ? `?${s}` : ""}`);
}
