import type { ReactNode } from "react";
import { LEGAL } from "@/app/(legal)/legal-info";
import { LegalLinks } from "@/components/layout/legal-links";
import { PoweredBy } from "@/components/layout/powered-by";
import { PublicNav, type PublicPageKey } from "./public-nav";

/** Frame for About, Help and Book a demo: the public bar on top, who we are at the bottom. */
export function PublicPage({ current, children }: { current: PublicPageKey; children: ReactNode }) {
  return (
    <div className="mx-auto flex min-h-svh w-full max-w-6xl flex-col px-4 sm:px-6">
      <header className="py-5">
        <PublicNav current={current} />
      </header>
      <main className="flex-1">{children}</main>
      <footer className="mt-16 grid gap-3 border-t py-6 text-sm text-muted-foreground">
        <p>
          {LEGAL.companyName}, {LEGAL.address}.{" "}
          <a href={`mailto:${LEGAL.helpEmail}`} className="font-medium text-foreground underline-offset-4 hover:underline">
            {LEGAL.helpEmail}
          </a>
        </p>
        <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
          <LegalLinks />
          <PoweredBy />
        </div>
      </footer>
    </div>
  );
}
