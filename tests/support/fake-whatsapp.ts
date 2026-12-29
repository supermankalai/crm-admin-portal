import type { DateString } from "@/domain/dates";
import { WhatsAppApiError, type WaPhoneInfo, type WaPricingRow, type WaTemplateInfo, type WhatsAppGraph } from "@/server/whatsapp/graph";

type FakeTemplate = WaTemplateInfo & { body: string; wabaId: string };

/** In-memory WhatsApp Cloud API for tests: fill the public fields, then inspect what the code sent. */
export class FakeWhatsAppGraph implements WhatsAppGraph {
  token = "business-token";
  /** canSee answers this (the token sees the WABA and its phone number). */
  visible = true;
  phone: WaPhoneInfo = { displayPhone: "+91 98765 43210", verifiedName: "Test Gym", quality: "GREEN", nameStatus: "APPROVED", limitTier: null };
  currency: string | null = "INR";
  templates = new Map<string, FakeTemplate>();
  sent: { phoneNumberId: string; to: string; name: string; params: { name: string; value: string }[] }[] = [];
  subscribed = new Set<string>();
  registered = new Map<string, string>();
  pricingRows: WaPricingRow[] = [];
  /** What sharedNumbers answers: the accounts and numbers the sign-in shared with the app. */
  shared: { wabaId: string; phoneNumberId: string }[] = [{ wabaId: "5550001", phoneNumberId: "5550002" }];
  calls: string[] = [];
  /** Thrown by the next call (and cleared), or only by the method named in `failOn`. */
  failNext: WhatsAppApiError | null = null;
  failOn: string | null = null;
  /** Thrown by every call to the method in `alwaysFailOn`. */
  alwaysFail: WhatsAppApiError | null = null;
  alwaysFailOn: string | null = null;
  private seq = 0;

  static error(code: number | null, status = 400) {
    return new WhatsAppApiError(`fake error ${code}`, status, code);
  }

  private check(name: string) {
    this.calls.push(name);
    if (this.alwaysFail && this.alwaysFailOn === name) throw this.alwaysFail;
    if (this.failNext && (!this.failOn || this.failOn === name)) {
      const e = this.failNext;
      this.failNext = null;
      this.failOn = null;
      throw e;
    }
  }

  /** Meta's review: approve or reject a template by name. */
  review(name: string, status: "APPROVED" | "REJECTED" | "PAUSED" | "DISABLED", rejectedReason: string | null = null, category = "UTILITY") {
    const t = this.templates.get(name);
    if (!t) throw new Error(`no fake template ${name}`);
    this.templates.set(name, { ...t, status, rejectedReason, category });
  }

  async exchangeCode(code: string) {
    this.check("exchangeCode");
    if (!code) throw FakeWhatsAppGraph.error(100);
    return { accessToken: this.token };
  }
  async sharedNumbers() {
    this.check("sharedNumbers");
    return this.shared;
  }
  async phoneNumber() {
    this.check("phoneNumber");
    return this.phone;
  }
  async wabaInfo() {
    this.check("wabaInfo");
    return { name: "Test WABA", currency: this.currency };
  }
  async canSee() {
    this.check("canSee");
    return this.visible;
  }
  async subscribeApp(wabaId: string) {
    this.check("subscribeApp");
    this.subscribed.add(wabaId);
  }
  async unsubscribeApp(wabaId: string) {
    this.check("unsubscribeApp");
    this.subscribed.delete(wabaId);
  }
  async register(phoneNumberId: string, _token: string, pin: string) {
    this.check("register");
    // Like Meta: a number registered with a two-step PIN only registers again with that PIN.
    const had = this.registered.get(phoneNumberId);
    if (had && had !== pin) throw FakeWhatsAppGraph.error(133005);
    this.registered.set(phoneNumberId, pin);
  }
  async createTemplate(wabaId: string, _token: string, t: { name: string; body: string; examples: Record<string, string>; category?: "UTILITY" | "MARKETING" }) {
    this.check("createTemplate");
    if (this.templates.has(t.name)) throw FakeWhatsAppGraph.error(100);
    const id = `tpl-${++this.seq}`;
    const category = t.category ?? "UTILITY";
    this.templates.set(t.name, { id, name: t.name, status: "PENDING", category, rejectedReason: null, body: t.body, wabaId });
    return { id, status: "PENDING", category };
  }
  async getTemplates(wabaId: string, _token: string, names: string[]) {
    this.check("getTemplates");
    const wanted = new Set(names);
    return [...this.templates.values()]
      .filter((t) => t.wabaId === wabaId && (!wanted.size || wanted.has(t.name)))
      .map(({ id, name, status, category, rejectedReason, body }) => ({ id, name, status, category, rejectedReason, body }));
  }
  async deleteTemplate(_wabaId: string, _token: string, name: string) {
    this.check("deleteTemplate");
    this.templates.delete(name);
  }
  async sendTemplate(phoneNumberId: string, _token: string, to: string, name: string, params: { name: string; value: string }[]) {
    this.check("sendTemplate");
    this.sent.push({ phoneNumberId, to, name, params });
    return { messageId: `wamid.${++this.seq}` };
  }
  async pricing(_wabaId: string, _token: string, startUnix: number, endUnix: number) {
    this.check("pricing");
    const from: DateString = new Date(startUnix * 1000).toISOString().slice(0, 10);
    const to: DateString = new Date(endUnix * 1000).toISOString().slice(0, 10);
    return this.pricingRows.filter((r) => r.date >= from && r.date <= to);
  }
}
