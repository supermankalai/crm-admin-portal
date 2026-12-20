import type { Metadata } from "next";
import Link from "next/link";
import { LegalPage } from "../legal-page";
import { LEGAL } from "../legal-info";

export const metadata: Metadata = { title: `Terms of service · ${LEGAL.productName}` };

/** Public terms of service. Owner-reviewed text; see legal-info.ts. */
export default function TermsPage() {
  const { productName: p, companyName: c } = LEGAL;
  return (
    <LegalPage title="Terms of service">
      <p>
        These terms apply to gyms and their staff using {p}, provided by {c}. By creating or using a {p} account you agree to them.
      </p>

      <h2>Your account</h2>
      <ul>
        <li>Keep sign-in details private; you are responsible for what is done with your staff accounts.</li>
        <li>Only record data you are allowed to collect, and tell your members and enquiries how you use it.</li>
        <li>Don&apos;t use {p} to send spam, break the law, or access another gym&apos;s data.</li>
      </ul>

      <h2>Connected services</h2>
      <p>
        If you connect Facebook or Instagram, you confirm you manage that Page and ad account, and Meta&apos;s own terms apply to your
        ads and lead forms. You can disconnect at any time in Marketing → Meta ads.
      </p>

      <h2>Plans and payment</h2>
      <p>Features and limits depend on your plan. Fees are shown before you subscribe; unpaid accounts may become read-only.</p>

      <h2>Your data</h2>
      <p>
        Your gym&apos;s data stays yours. We process it only to run {p} for you, as described in our{" "}
        <Link href="/privacy" className="underline">privacy policy</Link>. You can export it while your account is active. After you close
        your account we delete it within 30 days.
      </p>

      <h2>Availability and liability</h2>
      <p>
        We work to keep {p} available and secure but can&apos;t promise it will never be interrupted. To the extent the law allows, our
        liability is limited to the fees you paid in the 12 months before the claim.
      </p>

      <h2>Changes</h2>
      <p>We may update these terms; we will tell account owners about important changes before they take effect.</p>
    </LegalPage>
  );
}
