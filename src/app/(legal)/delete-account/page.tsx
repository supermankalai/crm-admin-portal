import type { Metadata } from "next";
import Link from "next/link";
import { LEGAL } from "../legal-info";
import { LegalPage } from "../legal-page";

export const metadata: Metadata = {
  title: "Delete your account",
  description: `How to delete your ${LEGAL.productName} account and personal data.`,
};

/**
 * Public account deletion page: the URL given to Google Play ("delete account" web link) and Meta.
 * Anyone can open it without the app or an account. Keep it in line with the app's delete screen,
 * /privacy and /terms.
 */
export default function DeleteAccountPage() {
  const p = LEGAL.productName;
  const email = LEGAL.contactEmail;
  const mail = (subject: string) => (
    <a href={`mailto:${email}?subject=${encodeURIComponent(subject)}`} className="underline">
      {email}
    </a>
  );

  return (
    <LegalPage title="Delete your account and data">
      <p>
        {p} is run by {LEGAL.companyName} for gyms. Your gym decides what it records about you, so most requests go to the gym, and you
        can always write to us instead. You don&apos;t need the app to ask.
      </p>

      <h2>Gym members</h2>
      <h3>In the app</h3>
      <p>
        Open the {p} member app and go to <strong>More → My details → Delete my account</strong>. Your gym gets the request and
        completes it.
      </p>
      <h3>Without the app</h3>
      <p>
        Ask your gym&apos;s front desk, or email {mail("Delete my member account")} from the email address your gym has for you, with the
        gym&apos;s name. We pass it to the gym, or act on it ourselves, within 30 days.
      </p>
      <h3>What is deleted</h3>
      <ul>
        <li>Your app account for that gym is closed and you are signed out.</li>
        <li>Your contact details, emergency contact, measurements, progress photos, workouts and notifications are deleted.</li>
        <li>
          Invoices, payments and visit records are kept for the gym&apos;s accounts and tax records, without your name.
        </li>
        <li>Your membership itself isn&apos;t cancelled by this; speak to the gym about that.</li>
      </ul>

      <h2>Gym staff</h2>
      <p>
        Ask your gym&apos;s owner to remove you from the team in Staff. To delete your {p} sign-in itself, email{" "}
        {mail("Delete my staff account")} from that account&apos;s email address. We delete it within 30 days, unless you still work for
        a gym on {p}.
      </p>

      <h2>Gym owners</h2>
      <p>
        To close your gym&apos;s account and delete its data, email {mail("Close my gym account")} from the owner&apos;s email address.
        Export anything you want to keep first. After the account is closed we delete its data within 30 days, as our{" "}
        <Link href="/terms" className="underline">terms</Link> say.
      </p>

      <h2>Enquiries and Facebook</h2>
      <p>
        If you sent a gym an enquiry, ask that gym to delete it, or email us. If you removed {p} from your Facebook account, see{" "}
        <Link href="/meta/deletion" className="underline">Facebook data deletion</Link>.
      </p>

      <p>
        More about what we hold and why: <Link href="/privacy" className="underline">privacy policy</Link>.
      </p>
    </LegalPage>
  );
}
