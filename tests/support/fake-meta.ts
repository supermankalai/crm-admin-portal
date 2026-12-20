import type { DateString } from "@/domain/dates";
import { MetaApiError, type CapiEvent, type MetaGraph, type MetaInsightRow, type MetaLead, type MetaPage } from "@/server/meta/graph";

/** In-memory Meta for tests: fill the public fields, then inspect what the code sent. */
export class FakeMetaGraph implements MetaGraph {
  token = "user-token";
  pages: MetaPage[] = [];
  adAccounts: { id: string; name: string; currency: string }[] = [];
  datasets: { id: string; name: string }[] = [];
  forms = new Map<string, { id: string; name: string; status: string }[]>();
  leads = new Map<string, MetaLead>();
  insights: MetaInsightRow[] = [];
  sent: { datasetId: string; token: string; events: CapiEvent[] }[] = [];
  subscribed = new Set<string>();
  calls: string[] = [];
  /** When set, every call throws it (and the matching method in `failOn`, if given, only that one). */
  failWith: MetaApiError | null = null;
  failOn: string | null = null;
  /** sendEvents refuses (error 100) any batch containing one of these lead ids, as Meta does. */
  rejectLeadIds = new Set<string>();

  private check(name: string) {
    this.calls.push(name);
    if (this.failWith && (!this.failOn || this.failOn === name)) throw this.failWith;
  }

  static error(code: number, status = 400) {
    return new MetaApiError(`fake error ${code}`, status, code);
  }

  async exchangeCode() {
    this.check("exchangeCode");
    return { accessToken: this.token };
  }
  async listPages() {
    this.check("listPages");
    return this.pages;
  }
  async listAdAccounts() {
    this.check("listAdAccounts");
    return this.adAccounts;
  }
  async listDatasets() {
    this.check("listDatasets");
    return this.datasets;
  }
  async subscribePage(pageId: string) {
    this.check("subscribePage");
    this.subscribed.add(pageId);
  }
  async unsubscribePage(pageId: string) {
    this.check("unsubscribePage");
    this.subscribed.delete(pageId);
  }
  async listLeadForms(pageId: string) {
    this.check("listLeadForms");
    return this.forms.get(pageId) ?? [];
  }
  async getLead(leadgenId: string) {
    this.check("getLead");
    const lead = this.leads.get(leadgenId);
    if (!lead) throw new MetaApiError("not found", 404, 100);
    return lead;
  }
  async listFormLeads(formId: string, _token: string, sinceUnix: number) {
    this.check("listFormLeads");
    return [...this.leads.values()].filter((l) => l.form_id === formId && Date.parse(l.created_time) / 1000 > sinceUnix);
  }
  async adInsights(_adAccountId: string, _token: string, since: DateString, until: DateString) {
    this.check("adInsights");
    return this.insights.filter((r) => r.date_start >= since && r.date_start <= until);
  }
  async sendEvents(datasetId: string, token: string, events: CapiEvent[]) {
    this.check("sendEvents");
    if (events.some((e) => this.rejectLeadIds.has(e.user_data.lead_id))) throw new MetaApiError("Invalid parameter", 400, 100);
    this.sent.push({ datasetId, token, events });
    return { received: events.length };
  }
}

/** A lead as Meta returns it. */
export function metaLead(id: string, over: Partial<MetaLead> & { phone?: string; name?: string } = {}): MetaLead {
  const { phone = "+919876500000", name = "Priya Raman", ...rest } = over;
  return {
    id,
    created_time: new Date().toISOString(),
    field_data: [
      { name: "full_name", values: [name] },
      { name: "phone_number", values: [phone] },
    ],
    form_id: "900",
    ad_id: "501",
    adset_id: "401",
    campaign_id: "301",
    campaign_name: "New year offer",
    platform: "fb",
    ...rest,
  };
}
