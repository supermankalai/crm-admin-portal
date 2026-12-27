import type { Metadata } from "next";
import Link from "next/link";
import { formatDate } from "@/domain/dates";
import { deletionRequestDate } from "@/server/services/marketing/meta/deletion";
import { LEGAL } from "../../legal-info";
import { LegalPage } from "../../legal-page";

export const metadata: Metadata = { title: "Facebook data deletion" };

/** Status page for Meta's data-deletion callback (docs/MARKETING_META.md D10). Public. */
export default async function MetaDeletionPage({ searchParams }: { searchParams: Promise<{ code?: string | string[] }> }) {
  const raw = (await searchParams).code;
  const code = typeof raw === "string" ? raw.trim().toUpperCase().slice(0, 20) : "";
  const at = code ? await deletionRequestDate(code) : null;

  return (
    <LegalPage title="Facebook data deletion">
      {code &&
        (at ? (
          <p className="rounded-[14px] border bg-muted/40 px-3.5 py-2.5">
            Request <strong className="font-mono">{code}</strong> received on {formatDate(at, "Asia/Kolkata", "long")}. It is complete: there was nothing to delete.
          </p>
        ) : (
          <p className="rounded-[14px] border bg-muted/40 px-3.5 py-2.5">We couldn&apos;t find a request with the code {code}.</p>
        ))}
      <p>
        {LEGAL.productName} doesn&apos;t keep your Facebook profile data. When a gym connects its Facebook Page, we receive only the answers people type into that
        gym&apos;s lead-ad forms, and those belong to the gym.
      </p>
      <h2>If you filled in a gym&apos;s lead form</h2>
      <p>Ask the gym to delete your details; they can do it from their lead list. You can also write to {LEGAL.contactEmail} and we&apos;ll pass it on.</p>
      <h2>If you run a gym</h2>
      <p>Disconnect Facebook &amp; Instagram in Marketing → Meta ads. Leads already received stay in your account until you delete them.</p>
      <p>
        See also our <Link href="/privacy" className="underline">privacy policy</Link>.
      </p>
    </LegalPage>
  );
}
