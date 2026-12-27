import { z } from "zod";
import { MAX_GRACE_DAYS, MAX_GROUP, MIN_GROUP, normalizePin, normalizeSerial, STAFF_PIN_BASE } from "../domain/biometric";

const id = z.string().trim().min(1).max(64);

const GROUP_MESSAGE = `Enter a group number from ${MIN_GROUP} to ${MAX_GROUP}.`;

/** The blocked group: empty means the device removes members instead (delete mode). */
const blockGroup = z
  .union([z.string(), z.number(), z.null()])
  .optional()
  .transform((v, c) => {
    const s = v === null || v === undefined ? "" : String(v).trim();
    if (s === "") return null;
    const n = Number(s);
    if (!/^\d+$/.test(s) || n < MIN_GROUP || n > MAX_GROUP) {
      c.addIssue({ code: "custom", message: GROUP_MESSAGE });
      return null;
    }
    return n;
  });

export const deviceSchema = z
  .object({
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
  blockGroup,
  allowGroup: z.coerce.number({ error: GROUP_MESSAGE }).int(GROUP_MESSAGE).min(MIN_GROUP, GROUP_MESSAGE).max(MAX_GROUP, GROUP_MESSAGE).default(MIN_GROUP),
  })
  .superRefine((v, c) => {
    if (v.blockGroup !== null && v.blockGroup === v.allowGroup) c.addIssue({ code: "custom", message: "Use a different group from the normal one.", path: ["blockGroup"] });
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

export const enrollSchema = z.object({ memberId: id, deviceId: id });
export const enrollStatusSchema = z.object({ commandId: id });

export const DOOR_ACCESS = ["AUTO", "ALWAYS_ALLOW", "BLOCKED"] as const;
export const doorAccessSchema = z.object({
  memberId: id,
  access: z.enum(DOOR_ACCESS),
  note: z
    .string()
    .trim()
    .max(200, "Keep the reason under 200 characters.")
    .nullish()
    .transform((v) => (v ? v : null)),
});
export const unlinkPinSchema = z.object({ pin });
