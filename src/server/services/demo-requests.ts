import "server-only";
import type { DemoRequestInput } from "@/lib/validation/demo";
import { recordPlatformAudit } from "@/server/audit/platform-audit";
import { withAnonymous, withPlatformAdmin } from "@/server/db/context";
import { getEmailProvider } from "@/server/email";
import { BRAND, renderEmail, type EmailContent } from "@/server/email/layout";
import { getEnv } from "@/server/env";
import { NotFoundError } from "@/server/errors";
import { logger } from "@/server/logger";
import type { RequestMeta } from "@/server/security/request-meta";

/**
 * Book a demo, from the public pages. A visitor leaves their details (demo_request_create; a second
 * press within a day returns the first request). The team is told at TRIAL_REQUEST_NOTIFY_EMAIL
 * (optional) and the visitor gets an acknowledgement; both best effort. Platform admins call back
 * and mark the request contacted.
 */

export type DemoRequestStatus = "NEW" | "CONTACTED";

/** Email is best effort: the request is saved either way. */
async function sendEmail(to: string, subject: string, content: EmailContent) {
  try {
    await getEmailProvider().send({ to, subject, ...renderEmail(content) });
  } catch (error) {
    logger.error("demo request email failed", { subject, error: (error as Error).message });
  }
}

function emailReceived(input: DemoRequestInput) {
  return sendEmail(input.email, `We've got your demo request`, {
    preview: "We'll call you to fix a time that suits you.",
    heading: "Thanks for asking for a demo",
    paragraphs: [
      `Hi ${input.contactName},`,
      `Thanks for your interest in ${BRAND}. Someone from our team will call you, usually within one working day, to fix a time for a short demo of ${BRAND} for ${input.gymName}.`,
      `You said ${input.bestTime === "Any time" ? "any time" : `the ${input.bestTime.toLowerCase()}`} suits you best. If anything changes, just reply to this email.`,
    ],
  });
}

async function notifyTeam(requestId: string, input: DemoRequestInput) {
  const to = getEnv().TRIAL_REQUEST_NOTIFY_EMAIL;
  if (!to) return;
  await sendEmail(to, `New demo request: ${input.gymName}`, {
    preview: `${input.contactName} from ${input.city} would like a demo.`,
    heading: "New demo request",
    paragraphs: ["Someone asked for a demo from the website. Give them a call to fix a time."],
    details: [
      ["Gym", `${input.gymName}, ${input.city}`],
      ["Contact", input.contactName],
      ["Phone", input.phone],
      ["Email", input.email],
      ["Best time to call", input.bestTime],
      ...(input.message ? ([["Note", input.message]] as [string, string][]) : []),
    ],
    button: { label: "Open demo requests", url: `${getEnv().APP_URL}/admin/demo-requests` },
  });
}

export async function createDemoRequest(input: DemoRequestInput, meta: RequestMeta) {
  const row = await withAnonymous(async (tx) => {
    const [r] = await tx.$queryRaw<{ id: string; created: boolean }[]>`
      SELECT * FROM demo_request_create(${input.contactName}, ${input.gymName}, ${input.phone}, ${input.email},
        ${input.city}, ${input.bestTime}, ${input.message}, ${meta.ip ?? null})`;
    if (r.created) {
      await recordPlatformAudit(tx, { action: "demo_request.create", actorUserId: null, targetType: "DemoRequest", targetId: r.id, metadata: { city: input.city }, meta });
    }
    return r;
  });
  if (row.created) {
    await emailReceived(input);
    await notifyTeam(row.id, input);
  }
  return { requestId: row.id, created: row.created };
}

const LIST_SELECT = {
  id: true,
  contactName: true,
  gymName: true,
  phone: true,
  email: true,
  city: true,
  bestTime: true,
  message: true,
  status: true,
  contactedAt: true,
  createdAt: true,
  contactedBy: { select: { name: true } },
} as const;

export function listDemoRequests(adminId: string, status: DemoRequestStatus) {
  return withPlatformAdmin(adminId, async (tx) => {
    const [rows, counts] = await Promise.all([
      tx.demoRequest.findMany({ where: { status }, orderBy: status === "NEW" ? { createdAt: "asc" } : { contactedAt: "desc" }, take: 200, select: LIST_SELECT }),
      tx.demoRequest.groupBy({ by: ["status"], _count: { _all: true } }),
    ]);
    return { rows, counts: Object.fromEntries(counts.map((c) => [c.status, c._count._all])) as Partial<Record<DemoRequestStatus, number>> };
  });
}

export function newDemoRequestCount(adminId: string) {
  return withPlatformAdmin(adminId, (tx) => tx.demoRequest.count({ where: { status: "NEW" } }));
}

/** Mark a request contacted (records who and when), or put it back to new. */
export function setDemoRequestStatus(adminId: string, requestId: string, status: DemoRequestStatus, meta: RequestMeta) {
  return withPlatformAdmin(adminId, async (tx) => {
    const contacted = status === "CONTACTED";
    const { count } = await tx.demoRequest.updateMany({
      where: { id: requestId, status: contacted ? "NEW" : "CONTACTED" },
      data: contacted ? { status, contactedAt: new Date(), contactedById: adminId } : { status, contactedAt: null, contactedById: null },
    });
    if (!count) {
      const exists = await tx.demoRequest.count({ where: { id: requestId } });
      if (!exists) throw new NotFoundError("Demo request not found.");
      return { status };
    }
    await recordPlatformAudit(tx, { action: contacted ? "demo_request.contacted" : "demo_request.reopened", actorUserId: adminId, targetType: "DemoRequest", targetId: requestId, meta });
    return { status };
  });
}
