import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import * as WebBrowser from "expo-web-browser";
import { RenewSheet } from "@/components/home/renew-sheet";
import { __resetSessionForTests, __setSessionForTests } from "@/lib/session";

jest.mock("expo-web-browser", () => ({ openAuthSessionAsync: jest.fn(async () => ({ type: "success", url: "fitcrm://pay-return?purchase=pu1" })) }));

const gym = {
  phone: "+91 98765 43210", address: "12 MG Road, Chennai", shop: false, shopOrders: false,
  slug: "gym-a", name: "Iron Temple", brandColor: "#ea580c", logoUrl: null, timezone: "Asia/Kolkata", currency: "INR", role: "MEMBER" as const, permissions: [], access: { writable: true, reason: null, isTrial: false, endsAt: null },
};
const PAY_URL = "https://gympilot.test/pay/pu1?g=a&m=b&e=1&s=x";
const plans = (over: Record<string, unknown> = {}) => ({
  available: true,
  testMode: false,
  plans: [
    { id: "p6", name: "6 Months", durationDays: 180, totalMinor: 900000, currency: "INR", startDate: "2027-01-15", current: true },
    { id: "p1", name: "Monthly", durationDays: 30, totalMinor: 200000, currency: "INR", startDate: "2027-01-15", current: false },
  ],
  ...over,
});

type Reply = { status?: number; body: unknown };
let routes: Record<string, Reply> = {};
const calls: string[] = [];
function mockApi() {
  global.fetch = jest.fn(async (url: string, init?: RequestInit) => {
    const path = url.replace("https://api.test/api/mobile/v1", "").split("?")[0];
    const key = `${init?.method ?? "GET"} ${path}`;
    calls.push(key);
    const reply = routes[key] ?? { status: 404, body: { error: { code: "not_found", message: `no mock for ${key}` } } };
    const status = reply.status ?? 200;
    return { status, ok: status < 400, json: async () => reply.body };
  }) as unknown as typeof fetch;
}
const status = (s: string, message: string | null) => ({ body: { status: s, planName: "6 Months", startDate: "2027-01-15", totalMinor: 900000, message } });

async function show() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <RenewSheet open hasPlan onClose={() => undefined} />
    </QueryClientProvider>
  );
}

beforeEach(() => {
  __resetSessionForTests();
  __setSessionForTests({ phase: "signedIn", user: { id: "u", name: "Priya Raman" }, gym });
  calls.length = 0;
  routes = {
    "GET /member/online-pay/plans": { body: plans() },
    "POST /member/online-pay/purchases": { status: 201, body: { purchaseId: "pu1", payUrl: PAY_URL } },
    "GET /member/online-pay/purchases/pu1": status("PAID", "Paid. Your 6 Months plan starts 15 Jan"),
  };
  mockApi();
  (WebBrowser.openAuthSessionAsync as jest.Mock).mockClear();
});

describe("renew sheet with online payment", () => {
  it("lists the plans with the current one first and a Pay button", async () => {
    await show();
    const first = await screen.findByRole("radio", { name: "6 Months · ₹9,000 · starts 15 Jan" });
    expect(first.props.accessibilityState).toEqual(expect.objectContaining({ checked: true }));
    expect(screen.getByRole("radio", { name: "Monthly · ₹2,000 · starts 15 Jan" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Pay ₹9,000" })).toBeTruthy();
    await fireEvent.press(screen.getByRole("radio", { name: "Monthly · ₹2,000 · starts 15 Jan" }));
    expect(screen.getByRole("button", { name: "Pay ₹2,000" })).toBeTruthy();
    expect(screen.queryByText(/Test mode/)).toBeNull();
  });

  it("shows the gym's phone and address when online payment isn't available", async () => {
    routes["GET /member/online-pay/plans"] = { body: { available: false, testMode: false, plans: [] } };
    await show();
    expect(await screen.findByText("+91 98765 43210")).toBeTruthy();
    expect(screen.getByText("12 MG Road, Chennai")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^Pay / })).toBeNull();
  });

  it("opens the payment page and shows the paid message", async () => {
    await show();
    await fireEvent.press(await screen.findByRole("button", { name: "Pay ₹9,000" }));
    expect(await screen.findByText("Paid. Your 6 Months plan starts 15 Jan")).toBeTruthy();
    expect(WebBrowser.openAuthSessionAsync).toHaveBeenCalledWith(PAY_URL, "fitcrm://pay-return");
    expect(calls).toContain("POST /member/online-pay/purchases");
  });

  it("says the payment didn't finish when it failed", async () => {
    routes["GET /member/online-pay/purchases/pu1"] = status("FAILED", "Payment not finished");
    await show();
    await fireEvent.press(await screen.findByRole("button", { name: "Pay ₹9,000" }));
    expect(await screen.findByText("Payment not finished")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Try again" })).toBeTruthy();
  });

  it("says so in test mode", async () => {
    routes["GET /member/online-pay/plans"] = { body: plans({ testMode: true }) };
    await show();
    expect(await screen.findByText("Test mode: no real money is taken")).toBeTruthy();
  });

  it("can still pay at the desk instead", async () => {
    await show();
    await fireEvent.press(await screen.findByRole("button", { name: "Pay at the desk instead" }));
    await waitFor(() => expect(screen.getByText("+91 98765 43210")).toBeTruthy());
    expect(screen.queryByRole("button", { name: /^Pay ₹/ })).toBeNull();
  });
});
