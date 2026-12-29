import "server-only";
import { toDateString, type DateString } from "@/domain/dates";
import { fromMetaBody, toMetaBody } from "@/domain/whatsapp";
import { logger } from "@/server/logger";
import { whatsappConfig, type WhatsAppConfig } from "@/server/meta/config";

/**
 * Every call GymPilot makes to the WhatsApp Cloud API goes through this interface, so services take
 * it as a parameter and tests pass an in-memory fake (tests/support/fake-whatsapp.ts). Tokens travel
 * in the Authorization header; logs carry only HTTP status, Meta's error code and the path (ids only),
 * never phone numbers, names or message text.
 */

export type WaPhoneInfo = { displayPhone: string; verifiedName: string; quality: string | null; nameStatus: string | null; limitTier: string | null };
export type WaTemplateInfo = { id: string; name: string; status: string; category: string; rejectedReason: string | null; body: string | null };
export type WaPricingRow = { date: DateString; category: string; volume: number; cost: number };

export interface WhatsAppGraph {
  /** The business token from Embedded Signup's code (no redirect_uri for this flow). */
  exchangeCode(code: string): Promise<{ accessToken: string }>;
  /** The WhatsApp accounts this sign-in shared with the app, and their phone numbers. */
  sharedNumbers(token: string): Promise<{ wabaId: string; phoneNumberId: string }[]>;
  phoneNumber(phoneNumberId: string, token: string): Promise<WaPhoneInfo>;
  wabaInfo(wabaId: string, token: string): Promise<{ name: string; currency: string | null }>;
  /** Whether the token can see that phone number under that WhatsApp account. */
  canSee(wabaId: string, phoneNumberId: string, token: string): Promise<boolean>;
  subscribeApp(wabaId: string, token: string): Promise<void>;
  unsubscribeApp(wabaId: string, token: string): Promise<void>;
  register(phoneNumberId: string, token: string, pin: string): Promise<void>;
  createTemplate(wabaId: string, token: string, t: { name: string; body: string; examples: Record<string, string>; category: "UTILITY" | "MARKETING" }): Promise<{ id: string; status: string; category: string }>;
  /** GymPilot's templates (`gp_*`) in the account; `names` narrows to those names when not empty. */
  getTemplates(wabaId: string, token: string, names: string[]): Promise<WaTemplateInfo[]>;
  deleteTemplate(wabaId: string, token: string, name: string, id: string): Promise<void>;
  sendTemplate(phoneNumberId: string, token: string, to: string, name: string, params: { name: string; value: string }[]): Promise<{ messageId: string }>;
  /** Approximate cost and volume per day and pricing category (Meta's pricing_analytics). */
  pricing(wabaId: string, token: string, startUnix: number, endUnix: number): Promise<WaPricingRow[]>;
}

export class WhatsAppApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly code: number | null,
    public readonly subcode: number | null = null,
    /** Meta may have acted on the request (timeout, lost or unreadable answer): a send must not be repeated. */
    public readonly ambiguous = false
  ) {
    super(message);
    this.name = "WhatsAppApiError";
  }
}

const ID = /^\d{1,30}$/;
const MAX_PAGES = 20;

function id(value: string): string {
  if (!ID.test(value)) throw new WhatsAppApiError("Unexpected Meta id.", 400, 100);
  return value;
}

type Json = Record<string, unknown>;

/** Connection errors that happen before any request is sent. */
const NOT_SENT = new Set(["ECONNREFUSED", "ENOTFOUND", "EAI_AGAIN", "ENETUNREACH", "EHOSTUNREACH", "UND_ERR_CONNECT_TIMEOUT"]);

export function createWhatsAppGraph(cfg: Pick<WhatsAppConfig, "appId" | "appSecret" | "graphVersion">, fetchImpl: typeof fetch = fetch): WhatsAppGraph {
  const base = `https://graph.facebook.com/${cfg.graphVersion}`;

  async function call<T>(method: "GET" | "POST" | "DELETE", url: string, opts: { token?: string; query?: Record<string, string>; json?: Json } = {}): Promise<T> {
    const full = opts.query && Object.keys(opts.query).length ? `${url}${url.includes("?") ? "&" : "?"}${new URLSearchParams(opts.query)}` : url;
    let res: Response;
    try {
      res = await fetchImpl(full, {
        method,
        redirect: "error",
        signal: AbortSignal.timeout(15_000),
        headers: {
          ...(opts.token ? { Authorization: `Bearer ${opts.token}` } : {}),
          ...(opts.json ? { "Content-Type": "application/json" } : {}),
        },
        ...(opts.json ? { body: JSON.stringify(opts.json) } : {}),
      });
    } catch (error) {
      // Only a connection that never opened proves the request didn't reach Meta.
      const cause = (error as { cause?: { code?: string } } | null)?.cause?.code;
      const notSent = cause !== undefined && NOT_SENT.has(cause);
      throw new WhatsAppApiError("Meta didn't answer.", 0, null, null, !notSent);
    }
    const parsed = await res.json().then(
      (b: unknown) => b,
      () => undefined
    );
    if (parsed === undefined && res.ok) throw new WhatsAppApiError("Meta's answer couldn't be read.", res.status, null, null, true);
    const body = (parsed ?? {}) as { error?: { message?: string; code?: number; error_subcode?: number; error_user_msg?: string } } & T;
    if (!res.ok || body.error) {
      const code = body.error?.code ?? null;
      logger.warn("whatsapp api error", { status: res.status, code, subcode: body.error?.error_subcode ?? null, path: new URL(url).pathname });
      // Meta's error_user_msg explains the problem in plain words ("too many variables for its length"); message is often just "Invalid parameter".
      throw new WhatsAppApiError((body.error?.error_user_msg || body.error?.message)?.slice(0, 300) ?? "Meta request failed.", res.status, code, body.error?.error_subcode ?? null);
    }
    return body;
  }

  async function list<T>(path: string, token: string, query: Record<string, string>): Promise<T[]> {
    const out: T[] = [];
    let page = await call<{ data?: T[]; paging?: { next?: string } }>("GET", `${base}${path}`, { token, query });
    for (let i = 0; ; i++) {
      out.push(...(page.data ?? []));
      const next = page.paging?.next;
      if (!next || i + 1 >= MAX_PAGES || !next.startsWith("https://graph.facebook.com/")) break;
      page = await call<{ data?: T[]; paging?: { next?: string } }>("GET", next, { token });
    }
    return out;
  }

  return {
    async exchangeCode(code) {
      const r = await call<{ access_token: string }>("GET", `${base}/oauth/access_token`, { query: { client_id: cfg.appId, client_secret: cfg.appSecret, code } });
      return { accessToken: r.access_token };
    },
    async sharedNumbers(token) {
      // The app token reads which accounts the business shared (granular scopes of the user token).
      const r = await call<{ data?: { granular_scopes?: { scope?: string; target_ids?: string[] }[] } }>("GET", `${base}/debug_token`, {
        query: { input_token: token, access_token: `${cfg.appId}|${cfg.appSecret}` },
      });
      const wabas = new Set(
        (r.data?.granular_scopes ?? [])
          .filter((g) => g.scope === "whatsapp_business_management" || g.scope === "whatsapp_business_messaging")
          .flatMap((g) => g.target_ids ?? [])
          .filter((t) => /^\d{5,25}$/.test(t))
      );
      const out: { wabaId: string; phoneNumberId: string }[] = [];
      for (const wabaId of wabas) {
        const numbers = await list<{ id: string }>(`/${id(wabaId)}/phone_numbers`, token, { fields: "id" });
        for (const n of numbers) out.push({ wabaId, phoneNumberId: String(n.id) });
      }
      // Counts only: enough to see whether the sign-in shared an account, and whether it has numbers.
      logger.info("whatsapp shared assets", { accounts: wabas.size, numbers: out.length, scopes: (r.data?.granular_scopes ?? []).map((g) => g.scope ?? "").join(",") });
      return out;
    },
    async phoneNumber(phoneNumberId, token) {
      const r = await call<{ display_phone_number?: string; verified_name?: string; quality_rating?: string; name_status?: string }>("GET", `${base}/${id(phoneNumberId)}`, {
        token,
        query: { fields: "display_phone_number,verified_name,quality_rating,name_status" },
      });
      return { displayPhone: r.display_phone_number ?? "", verifiedName: r.verified_name ?? "", quality: r.quality_rating ?? null, nameStatus: r.name_status ?? null, limitTier: null };
    },
    async wabaInfo(wabaId, token) {
      const r = await call<{ name?: string; currency?: string }>("GET", `${base}/${id(wabaId)}`, { token, query: { fields: "name,currency" } });
      return { name: r.name ?? "", currency: r.currency ?? null };
    },
    async canSee(wabaId, phoneNumberId, token) {
      try {
        const numbers = await list<{ id: string }>(`/${id(wabaId)}/phone_numbers`, token, { fields: "id" });
        return numbers.some((n) => n.id === phoneNumberId);
      } catch (error) {
        if (error instanceof WhatsAppApiError && error.status >= 400 && error.status < 500) return false;
        throw error;
      }
    },
    async subscribeApp(wabaId, token) {
      await call("POST", `${base}/${id(wabaId)}/subscribed_apps`, { token });
    },
    async unsubscribeApp(wabaId, token) {
      await call("DELETE", `${base}/${id(wabaId)}/subscribed_apps`, { token });
    },
    async register(phoneNumberId, token, pin) {
      await call("POST", `${base}/${id(phoneNumberId)}/register`, { token, json: { messaging_product: "whatsapp", pin } });
    },
    async createTemplate(wabaId, token, t) {
      const params = [...new Set([...t.body.matchAll(/\{([a-z_]+)\}/g)].map((m) => m[1]))];
      const r = await call<{ id: string; status?: string; category?: string }>("POST", `${base}/${id(wabaId)}/message_templates`, {
        token,
        json: {
          name: t.name,
          language: "en",
          category: t.category,
          parameter_format: "NAMED",
          components: [
            {
              type: "BODY",
              text: toMetaBody(t.body),
              ...(params.length ? { example: { body_text_named_params: params.map((p) => ({ param_name: p, example: t.examples[p] ?? "-" })) } } : {}),
            },
          ],
        },
      });
      return { id: r.id, status: r.status ?? "PENDING", category: r.category ?? t.category };
    },
    async getTemplates(wabaId, token, names) {
      const rows = await list<{ id: string; name: string; status: string; category: string; rejected_reason?: string; components?: { type: string; text?: string }[] }>(`/${id(wabaId)}/message_templates`, token, {
        fields: "id,name,status,category,rejected_reason,components",
        name: "gp_",
        limit: "100",
      });
      const wanted = new Set(names);
      return rows
        .filter((t) => t.name.startsWith("gp_") && (!wanted.size || wanted.has(t.name)))
        .map((t) => ({ id: t.id, name: t.name, status: t.status, category: t.category, rejectedReason: t.rejected_reason && t.rejected_reason !== "NONE" ? t.rejected_reason : null, body: fromMetaBody(t.components?.find((c) => c.type === "BODY")?.text ?? null) }));
    },
    async deleteTemplate(wabaId, token, name, templateId) {
      await call("DELETE", `${base}/${id(wabaId)}/message_templates`, { token, query: { name, hsm_id: id(templateId) } });
    },
    async sendTemplate(phoneNumberId, token, to, name, params) {
      const r = await call<{ messages?: { id: string }[] }>("POST", `${base}/${id(phoneNumberId)}/messages`, {
        token,
        json: {
          messaging_product: "whatsapp",
          to: to.replace(/^\+/, ""),
          type: "template",
          template: {
            name,
            language: { code: "en" },
            components: params.length ? [{ type: "body", parameters: params.map((p) => ({ type: "text", parameter_name: p.name, text: p.value })) }] : [],
          },
        },
      });
      const messageId = r.messages?.[0]?.id;
      if (!messageId) throw new WhatsAppApiError("Meta returned no message id.", 200, null, null, true);
      return { messageId };
    },
    async pricing(wabaId, token, startUnix, endUnix) {
      const field = `pricing_analytics.start(${Math.floor(startUnix)}).end(${Math.floor(endUnix)}).granularity(DAILY).dimensions(["PRICING_CATEGORY"])`;
      const r = await call<{ pricing_analytics?: { data?: { data_points?: { start: number; volume?: number; cost?: number; pricing_category?: string }[] }[] } }>(
        "GET",
        `${base}/${id(wabaId)}`,
        { token, query: { fields: field } }
      );
      return (r.pricing_analytics?.data ?? []).flatMap((d) =>
        (d.data_points ?? []).map((p) => ({ date: toDateString(new Date(p.start * 1000)), category: p.pricing_category ?? "UNKNOWN", volume: p.volume ?? 0, cost: p.cost ?? 0 }))
      );
    },
  };
}

/** The real client, or null when WhatsApp isn't set up on this server. */
export function whatsappGraph(): WhatsAppGraph | null {
  const cfg = whatsappConfig();
  return cfg ? createWhatsAppGraph(cfg) : null;
}
