import "server-only";
import { timingSafeEqual } from "node:crypto";
import { withAnonymous } from "@/server/db/context";
import { AppError, UnauthenticatedError } from "@/server/errors";
import { metaConfig } from "@/server/meta/config";
import { verifyMetaSignature } from "@/server/meta/signature";

/**
 * Meta's webhook (docs/MARKETING_META.md D3). Only bodies signed with the app secret are read; each
 * `leadgen` change is stored through app_meta_webhook_store(), which finds the gym by Page and
 * ignores repeats. Processing happens after the response (route) and in the jobs worker.
 */

const MAX_CHANGES = 100;
const DIGITS = /^\d{1,40}$/;

type Change = { field?: string; value?: { leadgen_id?: string | number; page_id?: string | number; form_id?: string | number; ad_id?: string | number; created_time?: number } };
type Body = { object?: string; entry?: { id?: string; changes?: Change[] }[] };

const str = (v: string | number | undefined) => (v === undefined || v === null ? null : String(v));

export async function storeWebhook(rawBody: string, signature: string | null): Promise<string[]> {
  const cfg = metaConfig();
  if (!cfg) throw new AppError("Meta connect isn't set up on this server.", "meta_unavailable", 503);
  if (!verifyMetaSignature(rawBody, signature, cfg.appSecret)) throw new UnauthenticatedError("Invalid webhook signature.", "invalid_signature");
  let body: Body;
  try {
    body = JSON.parse(rawBody) as Body;
  } catch {
    throw new AppError("Invalid body.", "invalid_body", 400);
  }
  if (body.object !== "page") return [];
  const changes = (body.entry ?? []).flatMap((e) => (e.changes ?? []).filter((c) => c.field === "leadgen").map((c) => ({ ...c.value, page_id: c.value?.page_id ?? e.id })));
  const ids: string[] = [];
  for (const v of changes.slice(0, MAX_CHANGES)) {
    const leadgen = str(v.leadgen_id);
    const page = str(v.page_id);
    if (!leadgen || !page || !DIGITS.test(leadgen) || !DIGITS.test(page)) continue;
    const created = typeof v.created_time === "number" ? new Date(v.created_time * 1000) : null;
    const [row] = await withAnonymous((tx) =>
      tx.$queryRaw<{ id: string | null }[]>`SELECT app_meta_webhook_store(${page}, ${leadgen}, ${str(v.form_id)}, ${str(v.ad_id)}, ${created}) AS id`
    );
    if (row?.id) ids.push(row.id);
  }
  return ids;
}

/** Meta's subscription check: echo the challenge only for our verify token. */
export function verifyWebhookChallenge(q: { mode: string | null; token: string | null; challenge: string | null }): string | null {
  const cfg = metaConfig();
  if (!cfg || q.mode !== "subscribe" || !q.token || !q.challenge) return null;
  const a = Buffer.from(q.token);
  const b = Buffer.from(cfg.verifyToken);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  return q.challenge.slice(0, 200);
}
