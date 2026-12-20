import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { getEnv } from "@/server/env";
import { publicUrl } from "@/server/http/public-url";
import { ForbiddenError, ValidationError } from "@/server/errors";
import { checkState, datasetChoices, disconnectMeta, finishCallback, metaStatus, pendingChoices, saveConnection, setDataset, startConnect } from "@/server/services/marketing/meta/connect";
import { metaTokens } from "@/server/services/marketing/meta/tokens";
import { resolveTenant } from "@/server/tenant/resolve";
import type { TenantContext } from "@/server/tenant/types";
import { FakeMetaGraph } from "../support/fake-meta";
import { createTwoGyms, type World } from "../support/fixtures";
import { disconnectAll, getOwnerDb, truncateAll } from "../support/test-db";

/** Connecting a gym's Page and ad account (docs/MARKETING_META.md D2). */

let w: World;
let owner: TenantContext;
let desk: TenantContext;
let ownerB: TenantContext;
let graph: FakeMetaGraph;
const db = () => getOwnerDb();
const DAY = 86_400_000;
const u = (x: { id: string; name: string; email: string }) => ({ ...x, isSuperAdmin: false });

function fill(g: FakeMetaGraph) {
  g.pages = [
    { id: "111", name: "Gym A Page", accessToken: "page-token-111", instagram: { id: "17841", username: "gyma" } },
    { id: "222", name: "Other Page", accessToken: "page-token-222", instagram: null },
  ];
  g.adAccounts = [{ id: "act_555", name: "Gym A Ads", currency: "INR" }];
  g.datasets = [{ id: "777", name: "Gym A dataset" }];
  g.forms.set("111", [{ id: "900", name: "New year offer", status: "ACTIVE" }]);
  g.forms.set("222", [{ id: "901", name: "Other", status: "ACTIVE" }]);
}

beforeAll(async () => {
  await truncateAll();
  w = await createTwoGyms();
  const plan = await db().platformPlan.findFirstOrThrow({ where: { code: "TEST" } });
  for (const g of [w.gymA, w.gymB]) {
    await db().gym.update({ where: { id: g.id }, data: { status: "ACTIVE" } });
    await db().gymSubscription.create({ data: { gymId: g.id, planId: plan.id, status: "ACTIVE", currentPeriodStart: new Date(Date.now() - DAY), currentPeriodEnd: new Date(Date.now() + 30 * DAY) } });
  }
  owner = (await resolveTenant(u(w.users.ownerA), "gym-a"))!;
  desk = (await resolveTenant(u(w.users.deskA), "gym-a"))!;
  ownerB = (await resolveTenant(u(w.users.ownerB), "gym-b"))!;
});

beforeEach(async () => {
  graph = new FakeMetaGraph();
  fill(graph);
  await db().metaLeadForm.deleteMany({});
  await db().metaConnectPending.deleteMany({});
  await db().metaConnection.deleteMany({});
});

afterAll(disconnectAll);

describe("starting the connection", () => {
  it("sends owners to Meta's window with our configuration", () => {
    const { url, cookie } = startConnect(owner);
    const u = new URL(url);
    expect(u.origin + u.pathname).toBe("https://www.facebook.com/v25.0/dialog/oauth");
    expect(u.searchParams.get("config_id")).toBe("2000000000002");
    expect(u.searchParams.get("client_id")).toBe("1000000000001");
    expect(u.searchParams.get("redirect_uri")).toMatch(/\/api\/meta\/callback$/);
    expect(u.searchParams.get("response_type")).toBe("code");
    expect(checkState(cookie, u.searchParams.get("state"))).toEqual({ gymSlug: "gym-a" });
  });

  it("isn't for front desk", () => {
    expect(() => startConnect(desk)).toThrow(ForbiddenError);
  });

  it("rejects a tampered, mismatched or missing state", () => {
    const { url, cookie } = startConnect(owner);
    const state = new URL(url).searchParams.get("state");
    expect(checkState(undefined, state)).toBeNull();
    expect(checkState(cookie, "other-state")).toBeNull();
    expect(checkState(cookie.replace("gym-a", "gym-b"), state)).toBeNull();
    expect(checkState(`${cookie.slice(0, -2)}xx`, state)).toBeNull();
  });
});

describe("coming back from Meta", () => {
  it("builds browser redirects from APP_URL, not the app's internal address", () => {
    // Behind nginx the app sees itself as 127.0.0.1:3000; the browser must go to the public address.
    expect(publicUrl("/g/gym-a/marketing/meta?error=meta").toString()).toBe(new URL("/g/gym-a/marketing/meta?error=meta", getEnv().APP_URL).toString());
    expect(publicUrl("//evil.example/x").origin).toBe(new URL(getEnv().APP_URL).origin);
  });
});

describe("choosing what to connect", () => {
  it("offers the granted Pages, ad accounts and datasets without tokens", async () => {
    await finishCallback(owner, graph, "code-1");
    const choices = await pendingChoices(owner);
    expect(choices).toEqual({
      pages: [{ id: "111", name: "Gym A Page", instagramUsername: "gyma" }, { id: "222", name: "Other Page", instagramUsername: null }],
      adAccounts: [{ id: "act_555", name: "Gym A Ads", currency: "INR" }],
      datasets: [{ id: "777", name: "Gym A dataset" }],
    });
    expect(JSON.stringify(choices)).not.toContain("token");
    // Only people who can connect may see it.
    await expect(pendingChoices(desk)).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("still offers the Pages when Meta refuses the ad accounts (they're optional)", async () => {
    graph.failWith = FakeMetaGraph.error(200, 403);
    graph.failOn = "listAdAccounts";
    await finishCallback(owner, graph, "code-1");
    expect(await pendingChoices(owner)).toMatchObject({ pages: [{ id: "111" }, { id: "222" }], adAccounts: [], datasets: [] });
  });

  it("still offers the Pages and ad accounts when Meta refuses the datasets", async () => {
    graph.failWith = FakeMetaGraph.error(200, 403);
    graph.failOn = "listDatasets";
    await finishCallback(owner, graph, "code-1");
    expect(await pendingChoices(owner)).toMatchObject({ pages: [{ id: "111" }, { id: "222" }], adAccounts: [{ id: "act_555" }], datasets: [] });
  });

  it("fails when Meta refuses the Pages (nothing to connect)", async () => {
    graph.failWith = FakeMetaGraph.error(200, 403);
    graph.failOn = "listPages";
    await expect(finishCallback(owner, graph, "code-1")).rejects.toThrow();
  });

  it("connects the chosen Page, subscribes it and lists its forms", async () => {
    await finishCallback(owner, graph, "code-1");
    await saveConnection(owner, graph, { pageId: "111", adAccountId: "act_555", datasetId: "777" });
    const conn = await db().metaConnection.findUniqueOrThrow({ where: { gymId: w.gymA.id }, include: { forms: true } });
    expect(conn).toMatchObject({ status: "CONNECTED", pageId: "111", pageName: "Gym A Page", instagramUsername: "gyma", adAccountId: "act_555", adAccountCurrency: "INR", datasetId: "777", connectedById: w.staff.ownerA.id });
    expect(conn.forms.map((f) => f.id)).toEqual(["900"]);
    expect(Date.now() - conn.importFrom!.getTime()).toBeGreaterThan(29 * DAY);
    expect(metaTokens(w.gymA.id, conn.id).decPage(conn.pageTokenEnc)).toBe("page-token-111");
    expect(graph.subscribed.has("111")).toBe(true);
    expect(await db().metaConnectPending.count()).toBe(0);
    const audit = await db().auditLog.findFirstOrThrow({ where: { action: "meta.connected" }, orderBy: { createdAt: "desc" } });
    expect(JSON.stringify(audit)).not.toContain("page-token");
  });

  it("refuses a Page that wasn't granted, or with no choice pending", async () => {
    await expect(saveConnection(owner, graph, { pageId: "111", adAccountId: null, datasetId: null })).rejects.toBeInstanceOf(ValidationError);
    await finishCallback(owner, graph, "code-1");
    await expect(saveConnection(owner, graph, { pageId: "333", adAccountId: null, datasetId: null })).rejects.toBeInstanceOf(ValidationError);
  });

  it("refuses a Page another gym has connected", async () => {
    await finishCallback(ownerB, graph, "code-1");
    await saveConnection(ownerB, graph, { pageId: "111", adAccountId: null, datasetId: null });
    await finishCallback(owner, graph, "code-2");
    await expect(saveConnection(owner, graph, { pageId: "111", adAccountId: null, datasetId: null })).rejects.toThrow(/another GymPilot gym/);
  });

  it("moves to another Page on reconnect, letting go of the old one", async () => {
    await finishCallback(owner, graph, "code-1");
    await saveConnection(owner, graph, { pageId: "111", adAccountId: null, datasetId: null });
    await finishCallback(owner, graph, "code-2");
    await saveConnection(owner, graph, { pageId: "222", adAccountId: null, datasetId: null });
    expect(graph.subscribed).toEqual(new Set(["222"]));
    expect((await db().metaConnection.findUniqueOrThrow({ where: { gymId: w.gymA.id } })).pageId).toBe("222");
  });
});

describe("choosing a dataset later", () => {
  it("lists the ad account's datasets and saves the chosen one", async () => {
    await finishCallback(owner, graph, "code-1");
    await saveConnection(owner, graph, { pageId: "111", adAccountId: "act_555", datasetId: null });
    expect(await datasetChoices(owner, graph)).toEqual([{ id: "777", name: "Gym A dataset" }]);
    await setDataset(owner, graph, "777");
    expect(await db().metaConnection.findUniqueOrThrow({ where: { gymId: w.gymA.id } })).toMatchObject({ datasetId: "777", datasetName: "Gym A dataset" });
    await expect(setDataset(owner, graph, "999")).rejects.toBeInstanceOf(ValidationError);
    await expect(setDataset(desk, graph, "777")).rejects.toBeInstanceOf(ForbiddenError);
  });
});

describe("disconnecting", () => {
  it("forgets the tokens and lets go of the Page, even if Meta doesn't answer", async () => {
    await finishCallback(owner, graph, "code-1");
    await saveConnection(owner, graph, { pageId: "111", adAccountId: null, datasetId: null });
    graph.failWith = FakeMetaGraph.error(2, 500);
    await disconnectMeta(owner, graph);
    expect(await db().metaConnection.findUniqueOrThrow({ where: { gymId: w.gymA.id } })).toMatchObject({ status: "DISCONNECTED", pageTokenEnc: null, userTokenEnc: null });
    expect(await db().auditLog.count({ where: { action: "meta.disconnected", entityType: "MetaConnection" } })).toBeGreaterThan(0);
  });

  it("isn't for front desk", async () => {
    await expect(disconnectMeta(desk, graph)).rejects.toBeInstanceOf(ForbiddenError);
  });
});

describe("status", () => {
  it("shows front desk the connection, never a token", async () => {
    await finishCallback(owner, graph, "code-1");
    await saveConnection(owner, graph, { pageId: "111", adAccountId: "act_555", datasetId: null });
    const s = await metaStatus(desk);
    expect(s).toMatchObject({ configured: true, connection: { status: "CONNECTED", pageName: "Gym A Page", adAccountName: "Gym A Ads", datasetId: null } });
    expect(Object.keys(s.connection!).some((k) => /token/i.test(k))).toBe(false);
  });
});
