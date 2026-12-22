import { z } from "zod";
import { KEY_ID_PATTERN } from "../domain/online-pay";

const secret = (label: string) => z.string().trim().min(8, `Paste the full ${label}`).max(100, `That doesn't look like a ${label}`);

export const razorpayKeysSchema = z.object({
  keyId: z.string().trim().regex(KEY_ID_PATTERN, "Paste the Key ID from Razorpay (it starts with rzp_live_ or rzp_test_)"),
  keySecret: secret("Key Secret"),
  webhookSecret: secret("webhook secret"),
});
export type RazorpayKeysInput = z.output<typeof razorpayKeysSchema>;

export const onlinePaySwitchSchema = z.object({ enabled: z.boolean() });

export const startPurchaseSchema = z.object({ planId: z.string().min(1).max(64) });
export type StartPurchaseInput = z.output<typeof startPurchaseSchema>;

export const purchaseIdSchema = z.object({ purchaseId: z.string().min(1).max(64) });
