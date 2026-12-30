import Link from "next/link";
import type { ReactNode } from "react";
import { LEGAL } from "./legal-info";

/** Shared frame for the public legal pages. */
export function LegalPage({ title, updated = LEGAL.lastUpdated, children }: { title: string; updated?: string; children: ReactNode }) {
  return (
    <main className="mx-auto w-full max-w-2xl px-4 py-10">
      <p className="text-sm font-semibold">
        <Link href="/" className="underline-offset-4 hover:underline">
          {LEGAL.productName}
        </Link>
      </p>
      <h1 className="type-title mt-3 sm:text-[2rem]">{title}</h1>
      <p className="mt-1 text-sm text-muted-foreground">Last updated {updated}</p>
      {LEGAL.draft && (
        <p className="mt-4 rounded-[14px] border border-warn/40 bg-warn/10 px-3.5 py-2.5 text-sm">
          Draft: this text is waiting for review by {LEGAL.companyName} and may change.
        </p>
      )}
      <div className="mt-6 space-y-4 leading-relaxed [&_h2]:mt-8 [&_h2]:type-section [&_h2]:text-[1.25rem] [&_h3]:font-semibold [&_li]:ml-5 [&_li]:list-disc">{children}</div>
      <footer className="mt-10 grid gap-2 border-t pt-5 text-sm text-muted-foreground">
        <p>
          {LEGAL.companyName}, {LEGAL.address}. {LEGAL.contactEmail}
        </p>
        <p className="flex flex-wrap gap-x-4 gap-y-1">
          <Link href="/privacy" className="underline underline-offset-4">Privacy</Link>
          <Link href="/terms" className="underline underline-offset-4">Terms</Link>
          <Link href="/delete-account" className="underline underline-offset-4">Delete your account</Link>
          <span>
            Powered by{" "}
            <a href="https://aatralx.com" className="underline underline-offset-4" target="_blank" rel="noopener noreferrer">Aatralx.com</a>
          </span>
        </p>
      </footer>
    </main>
  );
}
