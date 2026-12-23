import { z } from "zod";

export const studioSwitchSchema = z.object({ enabled: z.boolean() });
export const studioPlanTickSchema = z.object({ planId: z.string().min(1).max(64), included: z.boolean() });
