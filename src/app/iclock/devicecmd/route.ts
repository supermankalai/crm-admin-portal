import type { NextRequest } from "next/server";
import { deviceCall, readBody, respond, tooLarge } from "@/server/services/biometric/http";
import { deviceResults } from "@/server/services/biometric/protocol";

/** POST /iclock/devicecmd: the device reports the results of our commands. */
export async function POST(request: NextRequest) {
  const body = await readBody(request);
  if (body === null) return tooLarge();
  return respond(request, () => deviceResults({ ...deviceCall(request), body }));
}
