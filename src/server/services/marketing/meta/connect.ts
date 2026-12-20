import "server-only";
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { createId } from "@paralleldrive/cuid2";
import { META_IMPORT_DAYS } from "@/domain/meta";
import { Prisma } from "@/generated/prisma/client";
import { recordAudit } from "@/server/audit/tenant-audit";
import { decryptJson, encryptJson } from "@/server/crypto";
import { AppError, ValidationError } from "@/server/errors";
import { logger } from "@/server/logger";
import { metaConfig } from "@/server/meta/config";
import { MetaApiError, type MetaGraph, type MetaPage } from "@/server/meta/graph";
import { metaKey } from "@/server/meta/keys";
import { assertCan, assertWritable, hasPermission, inTenant } from "@/server/tenant/guards";
import type { TenantContext } from "@/server/tenant/types";
import { assertMarketing } from "../shared";
import { metaTokens } from "./tokens";

/**
 * Connecting a gym's Facebook Page and ad account (docs/MARKETING_META.md D2): Facebook Login for
 * Business by server-side redirect, a short-lived encrypted choice, then the owner's pick.
 */

const STATE_MINUTES = 10;
const PENDING_MINUTES = 30;
const MAX_PAGES = 25;
const MAX_DATASETS = 50;
const DAY = 86_400_000;

type Pending = {
  token: string;
  pages: MetaPage[];
  adAccounts: { id: string; name: string; currency: string }[];
  datasets: { id: string; name: string }[];
};

function config() {
  const cfg = metaConfig();
  if (!cfg) throw new AppError("Meta connect isn't set up on this server.", "meta_unavailable", 503);
  return cfg;
}

function guardManage(ctx: TenantContext) {
  assertCan(ctx, "marketing.manage");
  assertMarketing(ctx);
  assertWritable(ctx);
}

const mac = (text: string) => createHmac("sha256", metaKey("state")).update(text).digest("base64url");

/** Meta's login window for this gym, and the signed cookie that proves the answer is ours. */
export function startConnect(ctx: TenantContext): { url: string; cookie: string } {
  guardManage(ctx);
  const cfg = config();
  const state = randomBytes(24).toString("base64url");
  const expires = Date.now() + STATE_MINUTES * 60_000;
  const cookie = `${ctx.gym.slug}.${state}.${expires}.${mac(`${ctx.gym.slug}|${state}|${expires}`)}`;
  const url = new URL(`https://www.facebook.com/${cfg.graphVersion}/dialog/oauth`);
  url.search = new URLSearchParams({
    client_id: cfg.appId,
    redirect_uri: cfg.redirectUri,
    config_id: cfg.loginConfigId,
    response_type: "code",
    override_default_response_type: "true",
    state,
  }).toString();
  return { url: url.toString(), cookie };
}

export const META_STATE_COOKIE = "fitcrm_meta_state";
export const META_STATE_MAX_AGE = STATE_MINUTES * 60;

/** The gym the login window was opened for, if the cookie is ours, fresh, and matches Meta's state. */
export function checkState(cookie: string | undefined, state: string | null): { gymSlug: string } | null {
  if (!cookie || !state) return null;
  const [gymSlug, saved, expires, sig] = cookie.split(".");
  if (!gymSlug || !saved || !expires || !sig) return null;
  const want = Buffer.from(mac(`${gymSlug}|${saved}|${expires}`));
  const got = Buffer.from(sig);
  if (want.length !== got.length || !timingSafeEqual(want, got)) return null;
  if (Number(expires) < Date.now()) return null;
  const a = Buffer.from(saved);
  const b = Buffer.from(state);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  return { gymSlug };
}

const pendingContext = (ctx: TenantContext) => ({ gymId: ctx.gym.id, model: "MetaConnectPending", field: "data", recordId: ctx.user.id });

/** Meta sent the owner back: swap the code for the token and keep what was granted for 30 minutes. */
/** An optional Meta list: refused or failed → empty, logged without tokens. */
async function optional<T>(what: string, load: () => Promise<T[]>): Promise<T[]> {
  try {
    return await load();
  } catch (error) {
    if (!(error instanceof MetaApiError)) throw error;
    logger.warn("meta optional list refused", { what, status: error.status, code: error.code });
    return [];
  }
}

export async function finishCallback(ctx: TenantContext, graph: MetaGraph, code: string): Promise<void> {
  guardManage(ctx);
  const cfg = config();
  const { accessToken } = await graph.exchangeCode(code, cfg.redirectUri);
  const pages = (await graph.listPages(accessToken)).slice(0, MAX_PAGES);
  // Ad accounts and datasets are optional (spend and sending stages back): if Meta refuses them,
  // e.g. the owner didn't grant ads access, the Page and its leads still connect.
  const adAccounts = (await optional("ad accounts", () => graph.listAdAccounts(accessToken))).slice(0, MAX_PAGES);
  const datasets = new Map<string, { id: string; name: string }>();
  for (const a of adAccounts) {
    for (const d of await optional("datasets", () => graph.listDatasets(accessToken, a.id))) if (datasets.size < MAX_DATASETS) datasets.set(d.id, d);
  }
  const data: Pending = { token: accessToken, pages, adAccounts, datasets: [...datasets.values()] };
  const dataEnc = encryptJson(data, pendingContext(ctx));
  const expiresAt = new Date(Date.now() + PENDING_MINUTES * 60_000);
  await inTenant(ctx, async (tx) => {
    await tx.metaConnectPending.deleteMany({ where: { userId: ctx.user.id } });
    await tx.metaConnectPending.createMany({ data: [{ gymId: ctx.gym.id, userId: ctx.user.id, dataEnc, expiresAt }] });
    await recordAudit(tx, ctx, { action: "meta.connect_started", entityType: "MetaConnection", changes: { pages: pages.length, adAccounts: adAccounts.length } });
  });
}

async function readPending(ctx: TenantContext): Promise<Pending | null> {
  const row = await inTenant(ctx, (tx) => tx.metaConnectPending.findFirst({ where: { userId: ctx.user.id, expiresAt: { gt: new Date() } } }));
  return row ? decryptJson<Pending>(row.dataEnc, pendingContext(ctx)) : null;
}

/** What the owner can pick from (no tokens). */
export async function pendingChoices(ctx: TenantContext) {
  assertCan(ctx, "marketing.manage");
  assertMarketing(ctx);
  const p = await readPending(ctx);
  if (!p) return null;
  return {
    pages: p.pages.map((x) => ({ id: x.id, name: x.name, instagramUsername: x.instagram?.username || null })),
    adAccounts: p.adAccounts,
    datasets: p.datasets,
  };
}

function isLivePageClash(error: unknown) {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002" && /live_page|pageId/.test(`${JSON.stringify(error.meta ?? {})} ${error.message}`);
}

export async function saveConnection(ctx: TenantContext, graph: MetaGraph, input: { pageId: string; adAccountId: string | null; datasetId: string | null }): Promise<void> {
  guardManage(ctx);
  const p = await readPending(ctx);
  if (!p) throw new ValidationError("That connection window has expired. Click Connect again.");
  const page = p.pages.find((x) => x.id === input.pageId);
  if (!page) throw new ValidationError("Choose one of the Pages you gave GymPilot access to.", { pageId: ["Choose a Page"] });
  const ad = input.adAccountId ? p.adAccounts.find((x) => x.id === input.adAccountId) : null;
  if (input.adAccountId && !ad) throw new ValidationError("Choose one of the ad accounts you gave GymPilot access to.", { adAccountId: ["Choose an ad account"] });
  const ds = input.datasetId ? p.datasets.find((x) => x.id === input.datasetId) : null;
  if (input.datasetId && !ds) throw new ValidationError("Choose one of the datasets listed.", { datasetId: ["Choose a dataset"] });

  const existing = await inTenant(ctx, (tx) => tx.metaConnection.findUnique({ where: { gymId: ctx.gym.id } }));
  if (existing?.pageTokenEnc && existing.pageId !== page.id) {
    const old = metaTokens(ctx.gym.id, existing.id).decPage(existing.pageTokenEnc);
    if (old) await graph.unsubscribePage(existing.pageId, old).catch(() => logger.warn("meta: old Page unsubscribe failed"));
  }
  await graph.subscribePage(page.id, page.accessToken);
  const forms = await graph.listLeadForms(page.id, page.accessToken);

  const id = existing?.id ?? createId();
  const t = metaTokens(ctx.gym.id, id);
  const now = new Date();
  const fields = {
    status: "CONNECTED" as const,
    statusReason: null,
    statusChangedAt: now,
    pageId: page.id,
    pageName: page.name.slice(0, 200),
    pageTokenEnc: t.encPage(page.accessToken),
    userTokenEnc: t.encUser(p.token),
    instagramId: page.instagram?.id ?? null,
    instagramUsername: page.instagram?.username || null,
    adAccountId: ad?.id ?? null,
    adAccountName: ad?.name.slice(0, 200) ?? null,
    adAccountCurrency: ad?.currency || null,
    datasetId: ds?.id ?? null,
    datasetName: ds?.name.slice(0, 200) ?? null,
    connectedById: ctx.staffId!,
    connectedAt: now,
    importFrom: new Date(now.getTime() - META_IMPORT_DAYS * DAY),
    lastPollAt: null,
  };
  try {
    await inTenant(ctx, async (tx) => {
      await tx.metaConnection.upsert({ where: { gymId: ctx.gym.id }, create: { id, gymId: ctx.gym.id, ...fields }, update: fields, select: { id: true } });
      await tx.metaLeadForm.deleteMany({ where: { connectionId: id } });
      if (forms.length) await tx.metaLeadForm.createMany({ data: forms.map((f) => ({ gymId: ctx.gym.id, id: f.id, connectionId: id, name: f.name.slice(0, 200), status: f.status })) });
      await tx.metaConnectPending.deleteMany({ where: { userId: ctx.user.id } });
      await recordAudit(tx, ctx, {
        action: existing ? "meta.reconnected" : "meta.connected",
        entityType: "MetaConnection",
        entityId: id,
        changes: { page: page.name, instagram: page.instagram?.username ?? null, adAccount: ad?.name ?? null, dataset: ds?.name ?? null },
      });
    });
  } catch (error) {
    if (isLivePageClash(error)) throw new ValidationError("This Facebook Page is connected to another GymPilot gym. Disconnect it there first.", { pageId: ["Already connected elsewhere"] });
    throw error;
  }
}

export async function disconnectMeta(ctx: TenantContext, graph: MetaGraph): Promise<void> {
  assertCan(ctx, "marketing.manage");
  assertWritable(ctx);
  const conn = await inTenant(ctx, (tx) => tx.metaConnection.findUnique({ where: { gymId: ctx.gym.id } }));
  if (!conn || conn.status === "DISCONNECTED") return;
  const token = metaTokens(ctx.gym.id, conn.id).decPage(conn.pageTokenEnc);
  if (token) await graph.unsubscribePage(conn.pageId, token).catch(() => logger.warn("meta: unsubscribe on disconnect failed"));
  await inTenant(ctx, async (tx) => {
    await tx.metaConnection.update({ where: { id: conn.id }, data: { status: "DISCONNECTED", statusReason: null, statusChangedAt: new Date(), pageTokenEnc: null, userTokenEnc: null, importFrom: null }, select: { id: true } });
    await recordAudit(tx, ctx, { action: "meta.disconnected", entityType: "MetaConnection", entityId: conn.id, changes: { page: conn.pageName } });
  });
}

async function connectedWithToken(ctx: TenantContext) {
  const conn = await inTenant(ctx, (tx) => tx.metaConnection.findUnique({ where: { gymId: ctx.gym.id } }));
  const token = conn?.status === "CONNECTED" ? metaTokens(ctx.gym.id, conn.id).decUser(conn.userTokenEnc) : null;
  if (!conn || !token) throw new ValidationError("Connect Facebook & Instagram first.");
  return { conn, token };
}

/** The connected ad account's datasets, for choosing where stage events go. */
export async function datasetChoices(ctx: TenantContext, graph: MetaGraph): Promise<{ id: string; name: string }[]> {
  guardManage(ctx);
  const { conn, token } = await connectedWithToken(ctx);
  return (await graph.listDatasets(token, conn.adAccountId)).slice(0, MAX_DATASETS);
}

export async function setDataset(ctx: TenantContext, graph: MetaGraph, datasetId: string): Promise<void> {
  guardManage(ctx);
  const { conn, token } = await connectedWithToken(ctx);
  const ds = (await graph.listDatasets(token, conn.adAccountId)).find((d) => d.id === datasetId);
  if (!ds) throw new ValidationError("Choose one of the datasets listed.", { datasetId: ["Choose a dataset"] });
  await inTenant(ctx, async (tx) => {
    await tx.metaConnection.update({ where: { id: conn.id }, data: { datasetId: ds.id, datasetName: ds.name.slice(0, 200) }, select: { id: true } });
    await recordAudit(tx, ctx, { action: "meta.dataset_set", entityType: "MetaConnection", entityId: conn.id, changes: { dataset: ds.name } });
  });
}

/** The Meta tab: connection (never tokens), forms, and this week's counts. */
export async function metaStatus(ctx: TenantContext) {
  assertCan(ctx, "leads.view");
  assertMarketing(ctx);
  const configured = metaConfig() !== null;
  const weekAgo = new Date(Date.now() - 7 * DAY);
  return inTenant(ctx, async (tx) => {
    const c = await tx.metaConnection.findUnique({
      where: { gymId: ctx.gym.id },
      select: {
        id: true, status: true, statusReason: true, statusChangedAt: true, pageId: true, pageName: true, instagramUsername: true,
        adAccountId: true, adAccountName: true, adAccountCurrency: true, datasetId: true, datasetName: true, connectedAt: true,
        importFrom: true, lastLeadAt: true, lastPollAt: true, lastSpendSyncAt: true, lastSpendRefreshAt: true,
        forms: { select: { id: true, name: true, status: true }, orderBy: { name: "asc" } },
      },
    });
    const counts = {
      leadsThisWeek: await tx.lead.count({ where: { createdVia: "META", metaTest: false, createdAt: { gte: weekAgo } } }),
      skippedThisWeek: await tx.metaWebhookEvent.count({ where: { status: "SKIPPED", receivedAt: { gte: weekAgo } } }),
      sentThisWeek: await tx.metaConversionEvent.count({ where: { status: "SENT", sentAt: { gte: weekAgo } } }),
      waitingToSend: await tx.metaConversionEvent.count({ where: { status: { in: ["PENDING", "FAILED"] } } }),
      failedThisWeek: await tx.metaConversionEvent.count({ where: { status: "FAILED", nextTryAt: null, createdAt: { gte: weekAgo } } }),
    };
    if (!c) return { configured, connection: null, forms: [], counts };
    const { forms, ...connection } = c;
    return { configured, connection, forms, counts };
  });
}

/** For the reconnect banner on every marketing page: the connection's state only. */
export async function metaConnectionState(ctx: TenantContext): Promise<{ status: string; statusReason: string | null } | null> {
  if (!hasPermission(ctx, "leads.view") || !ctx.plan?.features.marketing) return null;
  return inTenant(ctx, (tx) => tx.metaConnection.findUnique({ where: { gymId: ctx.gym.id }, select: { status: true, statusReason: true } }));
}
