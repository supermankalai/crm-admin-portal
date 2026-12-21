import { describe, expect, it } from "vitest";
import { createWhatsAppGraph, WhatsAppApiError } from "@/server/whatsapp/graph";

/** The real WhatsApp client's error handling: whether Meta may have acted on a send that went wrong. */

const cfg = { appId: "1", appSecret: "s", graphVersion: "v25.0" };
const send = (fetchImpl: typeof fetch) => createWhatsAppGraph(cfg, fetchImpl).sendTemplate("555", "token", "919800000001", "gp_welcome_1", []);
const caught = (p: Promise<unknown>) => p.then(() => null, (e: unknown) => e as WhatsAppApiError);
const json = (status: number, body: unknown) => (async () => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } })) as unknown as typeof fetch;

describe("WhatsApp client: Meta's explanation", () => {
  it("uses Meta's message for people, not its bare 'Invalid parameter'", async () => {
    const e = await caught(send(json(400, { error: { message: "Invalid parameter", code: 100, error_subcode: 2388293, error_user_title: "Parameters words ratio exceeds limit", error_user_msg: "This template has too many variables for its length." } })));
    expect(e!.message).toBe("This template has too many variables for its length.");
  });
});

describe("WhatsApp client: did Meta get the message?", () => {
  it("can't tell after a timeout", async () => {
    const e = await caught(send((async () => { throw new DOMException("The operation timed out.", "TimeoutError"); }) as unknown as typeof fetch));
    expect(e).toBeInstanceOf(WhatsAppApiError);
    expect(e!.ambiguous).toBe(true);
  });

  it("can't tell when Meta says OK without a message id", async () => {
    const e = await caught(send(json(200, {})));
    expect(e!.ambiguous).toBe(true);
  });

  it("knows it wasn't sent when the connection was refused before any request", async () => {
    const refused = Object.assign(new TypeError("fetch failed"), { cause: { code: "ECONNREFUSED" } });
    const e = await caught(send((async () => { throw refused; }) as unknown as typeof fetch));
    expect(e!.ambiguous).toBe(false);
  });

  it("knows it wasn't sent when Meta answers with an error", async () => {
    const e = await caught(send(json(400, { error: { message: "bad number", code: 131026 } })));
    expect(e).toMatchObject({ code: 131026, ambiguous: false });
  });
});
