import "server-only";
import type { DateString } from "@/domain/dates";
import type { MetaDisclaimer, MetaFieldData } from "@/domain/meta";
import { logger } from "@/server/logger";
import { metaConfig, type MetaConfig } from "./config";

/**
 * Every call GymPilot makes to Meta goes through this interface, so services take it as a parameter
 * and tests pass an in-memory fake (tests/support/fake-meta.ts). Logs carry only HTTP status and
 * Meta's error code: never tokens, never lead answers.
 */

export type MetaLead = {
  id: string;
  created_time: string;
  field_data: MetaFieldData;
  custom_disclaimer_responses?: MetaDisclaimer[];
  form_id?: string;
  ad_id?: string;
  ad_name?: string;
  adset_id?: string;
  campaign_id?: string;
  campaign_name?: string;
  platform?: string;
};

export type MetaInsightRow = {
  date_start: string;
  ad_id: string;
  ad_name?: string;
  adset_id?: string;
  adset_name?: string;
  campaign_id?: string;
  campaign_name?: string;
  spend?: string;
  impressions?: string;
  clicks?: string;
  actions?: { action_type: string; value: string }[];
  account_currency?: string;
};

export type CapiEvent = {
  event_name: string;
  event_time: number;
  action_source: "system_generated";
  /** Digits as text: Meta lead IDs are past JavaScript's safe integer range. Sent as a JSON number. */
  user_data: { lead_id: string };
  custom_data: { event_source: "crm"; lead_event_source: "GymPilot"; value?: number; currency?: string };
};

export type MetaPage = { id: string; name: string; accessToken: string; instagram: { id: string; username: string } | null };

export interface MetaGraph {
  exchangeCode(code: string, redirectUri: string): Promise<{ accessToken: string }>;
  listPages(token: string): Promise<MetaPage[]>;
  listAdAccounts(token: string): Promise<{ id: string; name: string; currency: string }[]>;
  listDatasets(token: string, adAccountId: string | null): Promise<{ id: string; name: string }[]>;
  subscribePage(pageId: string, pageToken: string): Promise<void>;
  unsubscribePage(pageId: string, pageToken: string): Promise<void>;
  listLeadForms(pageId: string, pageToken: string): Promise<{ id: string; name: string; status: string }[]>;
  getLead(leadgenId: string, pageToken: string): Promise<MetaLead>;
  listFormLeads(formId: string, pageToken: string, sinceUnix: number): Promise<MetaLead[]>;
  adInsights(adAccountId: string, token: string, since: DateString, until: DateString): Promise<MetaInsightRow[]>;
  sendEvents(datasetId: string, token: string, events: CapiEvent[]): Promise<{ received: number }>;
}

export class MetaApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly code: number,
    public readonly subcode: number | null = null
  ) {
    super(message);
    this.name = "MetaApiError";
  }
}

const LEAD_FIELDS = "id,created_time,field_data,custom_disclaimer_responses,form_id,ad_id,ad_name,adset_id,campaign_id,campaign_name,platform";
const MAX_PAGES = 20;
const ID = /^(act_)?\d{1,30}$/;

function assertId(id: string): string {
  if (!ID.test(id)) throw new MetaApiError("Unexpected Meta id.", 400, 100);
  return id;
}

export function createMetaGraph(cfg: Pick<MetaConfig, "appId" | "appSecret" | "graphVersion">, fetchImpl: typeof fetch = fetch): MetaGraph {
  const base = `https://graph.facebook.com/${cfg.graphVersion}`;

  async function call<T>(method: "GET" | "POST" | "DELETE", url: string, params: Record<string, string>): Promise<T> {
    const body = new URLSearchParams(params);
    const full = method === "GET" || method === "DELETE" ? `${url}${url.includes("?") ? "&" : "?"}${body}` : url;
    let res: Response;
    try {
      res = await fetchImpl(full, {
        method,
        redirect: "error",
        signal: AbortSignal.timeout(15_000),
        ...(method === "POST" ? { body, headers: { "Content-Type": "application/x-www-form-urlencoded" } } : {}),
      });
    } catch {
      throw new MetaApiError("Meta didn't answer.", 0, -1);
    }
    const json = (await res.json().catch(() => ({}))) as { error?: { message?: string; code?: number; error_subcode?: number } } & T;
    if (!res.ok || json.error) {
      const code = json.error?.code ?? -1;
      // The path names the endpoint (ids only); the query, which holds tokens, is never logged.
      logger.warn("meta api error", { status: res.status, code, subcode: json.error?.error_subcode ?? null, path: new URL(url).pathname, message: json.error?.message?.slice(0, 300) ?? null });
      throw new MetaApiError(json.error?.message ?? "Meta request failed.", res.status, code, json.error?.error_subcode ?? null);
    }
    return json;
  }

  /** GET with paging: follows `paging.next` (Meta's own absolute URL on graph.facebook.com). */
  async function list<T>(path: string, params: Record<string, string>): Promise<T[]> {
    const out: T[] = [];
    let page = await call<{ data?: T[]; paging?: { next?: string } }>("GET", `${base}${path}`, params);
    for (let i = 0; ; i++) {
      out.push(...(page.data ?? []));
      const next = page.paging?.next;
      if (!next || i + 1 >= MAX_PAGES || !next.startsWith("https://graph.facebook.com/")) break;
      page = await call<{ data?: T[]; paging?: { next?: string } }>("GET", next, {});
    }
    return out;
  }

  return {
    async exchangeCode(code, redirectUri) {
      const r = await call<{ access_token: string }>("GET", `${base}/oauth/access_token`, { client_id: cfg.appId, client_secret: cfg.appSecret, redirect_uri: redirectUri, code });
      return { accessToken: r.access_token };
    },
    async listPages(token) {
      const rows = await list<{ id: string; name: string; access_token?: string; instagram_business_account?: { id: string; username?: string } }>("/me/accounts", {
        access_token: token,
        fields: "id,name,access_token,instagram_business_account{id,username}",
        limit: "100",
      });
      return rows
        .filter((p) => p.access_token)
        .map((p) => ({ id: p.id, name: p.name, accessToken: p.access_token!, instagram: p.instagram_business_account ? { id: p.instagram_business_account.id, username: p.instagram_business_account.username ?? "" } : null }));
    },
    async listAdAccounts(token) {
      const rows = await list<{ id: string; name?: string; currency?: string }>("/me/adaccounts", { access_token: token, fields: "id,name,currency", limit: "100" });
      return rows.map((a) => ({ id: a.id, name: a.name ?? a.id, currency: a.currency ?? "" }));
    },
    async listDatasets(token, adAccountId) {
      if (!adAccountId) return [];
      const rows = await list<{ id: string; name?: string }>(`/${assertId(adAccountId)}/adspixels`, { access_token: token, fields: "id,name", limit: "100" });
      return rows.map((d) => ({ id: d.id, name: d.name ?? d.id }));
    },
    async subscribePage(pageId, pageToken) {
      await call("POST", `${base}/${assertId(pageId)}/subscribed_apps`, { access_token: pageToken, subscribed_fields: "leadgen" });
    },
    async unsubscribePage(pageId, pageToken) {
      await call("DELETE", `${base}/${assertId(pageId)}/subscribed_apps`, { access_token: pageToken });
    },
    async listLeadForms(pageId, pageToken) {
      const rows = await list<{ id: string; name?: string; status?: string }>(`/${assertId(pageId)}/leadgen_forms`, { access_token: pageToken, fields: "id,name,status", limit: "100" });
      return rows.map((f) => ({ id: f.id, name: f.name ?? f.id, status: f.status ?? "ACTIVE" }));
    },
    async getLead(leadgenId, pageToken) {
      return call<MetaLead>("GET", `${base}/${assertId(leadgenId)}`, { access_token: pageToken, fields: LEAD_FIELDS });
    },
    async listFormLeads(formId, pageToken, sinceUnix) {
      return list<MetaLead>(`/${assertId(formId)}/leads`, {
        access_token: pageToken,
        fields: LEAD_FIELDS,
        filtering: JSON.stringify([{ field: "time_created", operator: "GREATER_THAN", value: sinceUnix }]),
        limit: "100",
      });
    },
    async adInsights(adAccountId, token, since, until) {
      return list<MetaInsightRow>(`/${assertId(adAccountId)}/insights`, {
        access_token: token,
        level: "ad",
        time_increment: "1",
        time_range: JSON.stringify({ since, until }),
        fields: "ad_id,ad_name,adset_id,adset_name,campaign_id,campaign_name,spend,impressions,clicks,actions,account_currency",
        limit: "500",
      });
    },
    async sendEvents(datasetId, token, events) {
      const r = await call<{ events_received?: number }>("POST", `${base}/${assertId(datasetId)}/events`, { access_token: token, data: capiJson(events) });
      return { received: r.events_received ?? 0 };
    },
  };
}

/** The events as JSON, with each lead_id written as a bare number (exact, unlike Number()). */
export function capiJson(events: CapiEvent[]): string {
  return JSON.stringify(events).replace(/"lead_id":"(\d{1,30})"/g, '"lead_id":$1');
}

/** The real Graph client, or null when Meta connect isn't set up on this server. */
export function metaGraph(): MetaGraph | null {
  const cfg = metaConfig();
  return cfg ? createMetaGraph(cfg) : null;
}
