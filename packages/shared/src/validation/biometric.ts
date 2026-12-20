import { z } from "zod";
import { MAX_GRACE_DAYS, normalizePin, normalizeSerial, STAFF_PIN_BASE } from "../domain/biometric";

const id = z.string().trim().min(1).max(64);

export const deviceSchema = z.object({
  deviceId: id.optional(),
  name: z.string().trim().min(1, "Enter a name, e.g. Main entrance").max(60),
  serialNumber: z
    .string()
    .trim()
    .transform((v, c) => {
      const serial = normalizeSerial(v);
      if (!serial) c.addIssue({ code: "custom", message: "Enter the serial number shown on the device (6–24 letters and digits)." });
      return serial ?? "";
    }),
  locationId: id,
  allowedIp: z
    .string()
    .trim()
    .transform((v, c) => {
      if (v === "") return null;
      if (!z.union([z.ipv4(), z.ipv6()]).safeParse(v).success) c.addIssue({ code: "custom", message: "Enter an IP address, or leave it empty." });
      return v;
    }),
  removeExpired: z.boolean(),
  removeGraceDays: z.coerce.number().int().min(0).max(MAX_GRACE_DAYS),
});

export const deviceIdSchema = z.object({ deviceId: id });
export const deviceActiveSchema = z.object({ deviceId: id, active: z.boolean() });

const pin = z
  .string()
  .trim()
  .transform((v, c) => {
    const p = normalizePin(v);
    if (!p || p === "0") c.addIssue({ code: "custom", message: "A device ID is a number." });
    else if (Number(p) >= STAFF_PIN_BASE) c.addIssue({ code: "custom", message: `Device IDs from ${STAFF_PIN_BASE} up are for staff.` });
    return p ?? "";
  });

export const linkPinSchema = z.object({ pin, memberId: id });
export const unlinkPinSchema = z.object({ pin });
