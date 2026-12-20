"use client";

import { useOptimistic, useTransition } from "react";
import { useRouter } from "next/navigation";
import { MessageCircle } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { setWhatsAppConsentAction } from "@/app/g/[gymSlug]/marketing/whatsapp/actions";

/** Member page: whether the client agreed to WhatsApp messages, and the last messages sent (docs/superpowers/specs/2026-12-20-whatsapp-messages-design.md). */

const STATUS: Record<string, { label: string; variant: "success" | "warning" | "danger" | "outline" | "info" }> = {
  QUEUED: { label: "Waiting", variant: "outline" },
  SENDING: { label: "Sending", variant: "outline" },
  SENT: { label: "Sent", variant: "info" },
  DELIVERED: { label: "Delivered", variant: "success" },
  READ: { label: "Read", variant: "success" },
  FAILED: { label: "Failed", variant: "danger" },
  CANCELLED: { label: "Cancelled", variant: "outline" },
  EXPIRED: { label: "Not sent (too late)", variant: "outline" },
};

export type WhatsAppCardMessage = { id: string; label: string; body: string; status: string; reason: string | null; when: string };

export function WhatsAppCard({
  gymSlug,
  memberId,
  optIn,
  optOutNote,
  messages,
  canEdit,
}: {
  gymSlug: string;
  memberId: string;
  optIn: boolean;
  optOutNote: string | null;
  messages: WhatsAppCardMessage[];
  canEdit: boolean;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [optInShown, setOptInShown] = useOptimistic(optIn);
  return (
    <Card className="lg:col-span-3" role="region" aria-label="WhatsApp updates">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <MessageCircle className="size-4" aria-hidden /> WhatsApp updates
        </CardTitle>
        <CardDescription>Automatic messages from the gym&apos;s WhatsApp number (Marketing → WhatsApp).</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4">
        <label className="flex items-start gap-2 text-sm">
          <input
            type="checkbox"
            className="mt-0.5 size-4"
            checked={optInShown}
            disabled={!canEdit || pending}
            onChange={(e) => {
              const next = e.target.checked;
              start(async () => {
                setOptInShown(next);
                const r = await setWhatsAppConsentAction(gymSlug, { memberId, optIn: next });
                if (!r.ok) return void toast.error(r.error);
                toast.success(next ? "WhatsApp updates switched on." : "WhatsApp updates switched off.");
                router.refresh();
              });
            }}
          />
          <span>
            The client agreed to receive WhatsApp messages from the gym.
            {optOutNote && <span className="block text-xs text-muted-foreground">{optOutNote}</span>}
          </span>
        </label>
        {messages.length ? (
          <ul className="grid gap-2">
            {messages.map((m) => (
              <li key={m.id} className="grid gap-1 rounded-lg border px-3 py-2 text-sm">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium">{m.label}</span>
                  <Badge variant={STATUS[m.status]?.variant ?? "outline"}>{STATUS[m.status]?.label ?? m.status}</Badge>
                  <span className="ml-auto text-xs text-muted-foreground">{m.when}</span>
                </div>
                <p className="whitespace-pre-wrap text-muted-foreground">{m.body}</p>
                {m.reason && <p className="text-xs text-muted-foreground">{m.reason}</p>}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">No WhatsApp messages yet.</p>
        )}
      </CardContent>
    </Card>
  );
}
