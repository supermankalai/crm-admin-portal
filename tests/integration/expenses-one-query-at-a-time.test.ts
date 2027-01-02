import pg from "pg";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { expenseFormOptions } from "@/server/services/expenses/setup";
import { resolveTenant } from "@/server/tenant/resolve";
import type { TenantContext } from "@/server/tenant/types";
import { createTwoGyms } from "../support/fixtures";
import { disconnectAll, getOwnerDb, truncateAll } from "../support/test-db";

/**
 * A transaction holds one database connection. Sending a second query on it before the first has
 * answered makes pg print "Calling client.query() when the client is already executing a query is
 * deprecated", and pg 9 will refuse it. The Add expense page showed that warning. (Prisma itself still
 * overlaps when it loads nested relations, on every page: that is not counted against expenses here.)
 */

type Queued = { _activeQuery?: unknown; _queryQueue?: unknown[] };
const realQuery = pg.Client.prototype.query;
let overlaps = 0;
let owner: TenantContext;

beforeAll(async () => {
  await truncateAll();
  const w = await createTwoGyms();
  await getOwnerDb().gym.update({ where: { id: w.gymA.id }, data: { status: "ACTIVE" } });
  const u = w.users.ownerA;
  owner = (await resolveTenant({ id: u.id, name: u.name, email: u.email ?? "", isSuperAdmin: false }, "gym-a"))!;
  pg.Client.prototype.query = function (this: Queued, ...args: unknown[]) {
    if (this._activeQuery || (this._queryQueue?.length ?? 0) > 0) overlaps++;
    return (realQuery as (...a: unknown[]) => unknown).apply(this, args);
  } as typeof realQuery;
});

afterEach(() => {
  overlaps = 0;
});

afterAll(async () => {
  pg.Client.prototype.query = realQuery;
  await disconnectAll();
});

describe("expenses send one query at a time on a connection", () => {
  it("the Add expense form options", async () => {
    const opts = await expenseFormOptions(owner);
    expect(opts.categories.length).toBeGreaterThan(0);
    expect(overlaps).toBe(0);
  });
});
