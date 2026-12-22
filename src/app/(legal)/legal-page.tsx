import Link from "next/link";
import type { ReactNode } from "react";
import { LEGAL } from "./legal-info";

/** Shared frame for the public legal pages. */
export function LegalPage({ title, children }: { title: string; children: ReactNode }) {
  return (
    <main className="mx-auto w-full max-w-2xl px-4 py-10">
      <p className="text-sm font-semibold text-primary">
        <Link href="/">{LEGAL.productName}</Link>
      </p>
      <h1 className="mt-2 text-3xl font-bold">{title}</h1>
      <p className="mt-1 text-sm text-muted-foreground">Last updated {LEGAL.lastUpdated}</p>
      {LEGAL.draft && (
        <p className="mt-4 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm">
          Draft: this text is waiting for review by {LEGAL.companyName} and may change.
        </p>
      )}
      <div className="mt-6 space-y-4 leading-relaxed [&_h2]:mt-8 [&_h2]:text-xl [&_h2]:font-semibold [&_h3]:font-semibold [&_li]:ml-5 [&_li]:list-disc">{children}</div>
      <footer className="mt-10 border-t pt-4 text-sm text-muted-foreground">
        {LEGAL.companyName} · {LEGAL.address} · {LEGAL.contactEmail} ·{" "}
        <Link href="/privacy" className="underline">Privacy</Link> · <Link href="/terms" className="underline">Terms</Link> ·{" "}
        <Link href="/delete-account" className="underline">Delete your account</Link> · Powered by{" "}
        <a href="https://aatralx.com" className="underline" target="_blank" rel="noopener noreferrer">Aatralx.com</a>
      </footer>
    </main>
  );
}
