"use client";

import Script from "next/script";
import { useEffect, useRef, useState } from "react";
import { Loader2, MessageCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { connectWhatsAppAction } from "@/app/g/[gymSlug]/marketing/whatsapp/actions";

/**
 * Runs Meta's WhatsApp Embedded Signup (v4): FB.login with the "GymPilot WhatsApp connect"
 * configuration returns a short-lived code, and a window message carries the chosen
 * WhatsApp account and number. Both go to the server, which finishes the connection.
 */

type FbLoginResponse = { authResponse?: { code?: string } | null; status?: string };
type Fb = {
  init(o: { appId: string; version: string; xfbml: boolean; autoLogAppEvents?: boolean }): void;
  login(cb: (r: FbLoginResponse) => void, o: Record<string, unknown>): void;
};
type Signup = { wabaId: string; phoneNumberId: string; businessId: string | null; coexistence: boolean };
const DETAILS_WAIT_MS = 4000;

declare global {
  interface Window {
    FB?: Fb;
  }
}

const isMetaOrigin = (origin: string) => {
  try {
    const host = new URL(origin).hostname;
    return host === "facebook.com" || host.endsWith(".facebook.com");
  } catch {
    return false;
  }
};

export function ConnectClient({ gymSlug, appId, configId, graphVersion, nonce }: { gymSlug: string; appId: string; configId: string; graphVersion: string; nonce?: string }) {
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const signup = useRef<Signup | null>(null);
  const code = useRef<string | null>(null);
  const sent = useRef(false);

  const waitTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // The code and the popup's account details arrive in either order. If the details don't come
  // within a few seconds of the code, the server asks Meta what was shared (missing = true).
  async function finish(missing = false) {
    if (sent.current || !code.current || (!signup.current && !missing)) return;
    sent.current = true;
    if (waitTimer.current) clearTimeout(waitTimer.current);
    const ids = signup.current ?? { wabaId: null, phoneNumberId: null, businessId: null, coexistence: false };
    const r = await connectWhatsAppAction(gymSlug, { code: code.current, ...ids });
    if (!r.ok) {
      sent.current = false;
      code.current = null;
      setBusy(false);
      setError(r.error);
      return;
    }
    window.location.assign(r.data.redirect);
  }

  useEffect(() => {
    function onMessage(event: MessageEvent) {
      if (!isMetaOrigin(event.origin)) return;
      let data: unknown = event.data;
      if (typeof data === "string") {
        try {
          data = JSON.parse(data);
        } catch {
          return;
        }
      }
      const d = data as { type?: string; event?: string; data?: { waba_id?: string; phone_number_id?: string; business_id?: string; error_message?: string } };
      if (d?.type !== "WA_EMBEDDED_SIGNUP") return;
      if (d.event === "FINISH" || d.event === "FINISH_WHATSAPP_BUSINESS_APP_ONBOARDING") {
        if (!d.data?.waba_id || !d.data.phone_number_id) return;
        signup.current = {
          wabaId: String(d.data.waba_id),
          phoneNumberId: String(d.data.phone_number_id),
          businessId: d.data.business_id ? String(d.data.business_id) : null,
          coexistence: d.event === "FINISH_WHATSAPP_BUSINESS_APP_ONBOARDING",
        };
        void finish();
      } else if (d.event === "FINISH_ONLY_WABA") {
        sent.current = true;
        setBusy(false);
        setError("Meta finished without a phone number. Click Connect again and add the gym's phone number in the last step.");
      } else if (d.event === "CANCEL") {
        setBusy(false);
        setError("The Facebook window was closed before the last step. Click Connect to start again.");
      } else if (d.event === "ERROR") {
        setBusy(false);
        setError(d.data?.error_message ? `Meta said: ${d.data.error_message}` : "Meta reported a problem. Click Connect to try again.");
      }
    }
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function connect() {
    if (!window.FB) return;
    setError(null);
    setBusy(true);
    signup.current = null;
    code.current = null;
    sent.current = false;
    if (waitTimer.current) clearTimeout(waitTimer.current);
    window.FB.login(
      (r) => {
        const c = r.authResponse?.code;
        if (!c) {
          setBusy(false);
          setError("The Facebook window was closed before the last step. Click Connect to start again.");
          return;
        }
        code.current = c;
        if (signup.current) void finish();
        else waitTimer.current = setTimeout(() => void finish(true), DETAILS_WAIT_MS);
      },
      { config_id: configId, response_type: "code", override_default_response_type: true, extras: { setup: {}, featureType: "", sessionInfoVersion: "3" } }
    );
  }

  return (
    <div className="mt-6 space-y-4">
      <Script
        src="https://connect.facebook.net/en_US/sdk.js"
        strategy="afterInteractive"
        nonce={nonce}
        crossOrigin="anonymous"
        onReady={() => {
          window.FB?.init({ appId, version: graphVersion, xfbml: false, autoLogAppEvents: false });
          setReady(Boolean(window.FB));
        }}
      />
      <p>A Facebook window opens. Follow the steps there, then come back here.</p>
      <ul className="ml-5 list-disc space-y-1 text-sm text-muted-foreground">
        <li>Choose or create your business and your WhatsApp Business account.</li>
        <li>Add the gym&apos;s phone number and enter the code WhatsApp sends to it.</li>
        <li>Meta bills your business directly for messages. Add a payment method in WhatsApp Manager afterwards.</li>
      </ul>
      {error && <p className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm">{error}</p>}
      <Button onClick={connect} disabled={!ready || busy}>
        {busy ? <Loader2 className="animate-spin" aria-hidden /> : <MessageCircle aria-hidden />} {busy ? "Connecting…" : "Connect WhatsApp"}
      </Button>
    </div>
  );
}
