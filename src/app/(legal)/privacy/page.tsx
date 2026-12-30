import type { Metadata } from "next";
import Link from "next/link";
import { LegalPage } from "../legal-page";
import { LEGAL } from "../legal-info";

export const metadata: Metadata = { title: "Privacy policy" };

/** Public privacy policy (Meta App Review requires one). Owner-reviewed text; see legal-info.ts. */
export default function PrivacyPage() {
  const { productName: p, companyName: c, contactEmail: email } = LEGAL;
  return (
    <LegalPage title="Privacy policy" updated="30 December 2026">
      <p>
        {p} is gym management software run by {c}. Gyms use it to manage members, memberships, payments, attendance, classes and
        enquiries. This policy explains what we hold, why, and how to have it deleted.
      </p>

      <h2>Who is responsible</h2>
      <p>
        Each gym decides what it records about its own members and enquiries and is responsible for that data. {c} stores and processes
        it on the gym&apos;s behalf, only to run {p} for that gym. For questions about a gym&apos;s records, contact the gym; for
        questions about {p} itself, email {email}.
      </p>

      <h2>What we hold</h2>
      <ul>
        <li>Gym staff accounts: name, email, phone and sign-in records.</li>
        <li>Members and enquiries entered by the gym or sent to it: name, phone, email, goals, attendance, memberships and payments.</li>
        <li>Technical records needed for security: sign-in attempts, audit logs, IP addresses for rate limiting.</li>
      </ul>
      <p>Phone numbers and other sensitive fields are encrypted, and each gym can only see its own records.</p>

      <h2>Data from Facebook and Instagram (Meta)</h2>
      <p>When a gym connects its Facebook Page and ad account, {p} receives, through Meta&apos;s official APIs:</p>
      <ul>
        <li>the names and IDs of the Page, its linked Instagram account, the ad account and the chosen dataset;</li>
        <li>answers to the gym&apos;s lead-ad forms (for example name, phone, email and the gym&apos;s own questions);</li>
        <li>the ad account&apos;s daily spend, impressions, clicks and campaign names.</li>
      </ul>
      <p>
        We use this only to show the gym its enquiries and its ad results, and we send back to Meta only the progress of each lead-ad
        enquiry (for example &quot;trial visited&quot; or &quot;joined&quot;), identified by Meta&apos;s own lead ID. We do not sell this
        data, use it for advertising of our own, or share it with anyone else. We do not store any Facebook profile data about the person
        who connects the gym.
      </p>
      <p>
        Access tokens are encrypted. When a gym disconnects, its tokens are deleted at once; enquiries already received stay in the
        gym&apos;s records until the gym deletes them.
      </p>

      <h2>WhatsApp messages</h2>
      <p>
        A gym can connect its own WhatsApp Business account to {p}. {p} then sends that gym&apos;s messages through Meta&apos;s
        WhatsApp Business Platform, on the gym&apos;s behalf, to its members and to people who asked about joining.
      </p>
      <h3>Which messages</h3>
      <ul>
        <li>
          to members: a welcome message, a reminder before a membership ends, a notice after it has ended, and a receipt when a payment
          is recorded;
        </li>
        <li>to people who sent an enquiry: a first reply, and up to two reminders if they do not answer;</li>
        <li>
          to people with a free trial or a guest pass: messages about their visit, such as a confirmation, a reminder the day before, and
          a message after the visit or if they missed it.
        </li>
      </ul>
      <p>
        The gym chooses which of these are switched on and may change their wording; Meta approves each wording before it is used.
        Some messages to enquiries and trial visitors invite them to visit or join the gym, so they are marketing messages. We do not
        send marketing messages for {c} or for any other business.
      </p>
      <h3>Who receives them</h3>
      <p>
        Only people recorded as agreeing to WhatsApp messages from the gym: they ticked it on the gym&apos;s join page or on its Facebook
        or Instagram form, the gym&apos;s staff recorded it, or the member who sent them a guest pass confirmed that they agreed. Anyone
        can reply STOP at any time, or ask the gym; from then on {p} sends them no more WhatsApp messages from that gym.
      </p>
      <h3>What we receive from Meta and what we keep</h3>
      <ul>
        <li>
          the name and IDs of the gym&apos;s WhatsApp Business account and phone number, and the approval status of its message
          templates;
        </li>
        <li>for each message we send: whether it was sent, delivered, read or failed;</li>
        <li>STOP replies, which we use only to switch that person&apos;s messages off;</li>
        <li>
          other replies: we use only the sender&apos;s number and the time. If the person sent an enquiry, we record when they replied, stop
          their enquiry reminders and tell the gym&apos;s staff to contact them.
        </li>
      </ul>
      <p>
        We keep the text of each message sent, encrypted, in the gym&apos;s message history. Phone numbers are stored encrypted. {p}
        does not store the text, photos or other content of replies; the gym reads those in its own WhatsApp. The sender&apos;s number is
        removed from Meta&apos;s notification once we have handled it, and the notification itself is deleted after 30 days.
      </p>
      <h3>Sharing and disconnecting</h3>
      <p>
        Messages are delivered by Meta, which processes them under the WhatsApp Business terms. We do not sell this data, use it for
        advertising of our own, or share it with anyone else. The gym&apos;s WhatsApp access token is encrypted; when the gym disconnects WhatsApp,
        the token is deleted at once, and the message history stays in the gym&apos;s records until the gym deletes it.
      </p>

      <h2>How long we keep it</h2>
      <p>
        For as long as the gym uses {p}, unless the gym deletes it sooner. When a gym closes its account, its data is deleted after the
        notice period in our terms.
      </p>

      <h2>Deleting your data</h2>
      <ul>
        <li>
          If you are a gym member or sent an enquiry, ask the gym to delete your record; they can do so in {p}. Members can also ask in
          the app. All the ways are on <Link href="/delete-account" className="underline">Delete your account</Link>.
        </li>
        <li>
          If you removed {p} from your Facebook account, see <Link href="/meta/deletion" className="underline">Facebook data deletion</Link>.
        </li>
        <li>To stop WhatsApp messages from a gym, reply STOP to any of them, or ask the gym.</li>
        <li>You can also email {email}; we will pass the request to the gym or act on it ourselves within 30 days.</li>
      </ul>

      <h2>Requests from public authorities</h2>
      <p>
        We disclose data to a public authority only when the law requires it, after checking that the request is valid and limiting what
        we disclose to what it requires. Where the law allows, we tell the gym concerned.
      </p>

      <h2>Contact</h2>
      <p>
        {c}, {LEGAL.address}. Udyam registration {LEGAL.registration}. Email {email}.
      </p>
    </LegalPage>
  );
}
