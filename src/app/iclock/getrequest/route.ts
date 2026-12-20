import type { NextRequest } from "next/server";
import { deviceCall, respond } from "@/server/services/biometric/http";
import { devicePoll } from "@/server/services/biometric/protocol";

/** GET /iclock/getrequest: the device polls for commands ("OK" when there are none). */
export function GET(request: NextRequest) {
  return respond(request, () => devicePoll({ ...deviceCall(request), info: request.nextUrl.searchParams.get("INFO") }));
}
