import type { NextRequest } from "next/server";
import { deviceCall, readBody, respond, tooLarge } from "@/server/services/biometric/http";
import { deviceHello, deviceUpload } from "@/server/services/biometric/protocol";

/**
 * eSSL / ZKTeco "cloud server" (ADMS) protocol; the /iclock paths are fixed in the device firmware.
 * GET: the device starts up and asks for its options. POST ?table=ATTLOG|OPERLOG: punches and users.
 * See docs/BIOMETRIC_ATTENDANCE.md.
 */

export function GET(request: NextRequest) {
  return respond(request, () => deviceHello(deviceCall(request)));
}

export async function POST(request: NextRequest) {
  const body = await readBody(request);
  if (body === null) return tooLarge();
  const q = request.nextUrl.searchParams;
  return respond(request, () => deviceUpload({ ...deviceCall(request), table: q.get("table"), stamp: q.get("Stamp"), body }));
}
