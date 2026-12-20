import "server-only";
import { decryptOptional, encryptField } from "@/server/crypto";

/** A connection's Meta tokens, encrypted and bound to the gym and the connection row. */
export function metaTokens(gymId: string, connectionId: string) {
  const c = (field: string) => ({ gymId, model: "MetaConnection", field, recordId: connectionId });
  return {
    encPage: (token: string) => encryptField(token, c("pageToken")),
    encUser: (token: string) => encryptField(token, c("userToken")),
    decPage: (stored: string | null) => decryptOptional(stored, c("pageToken")),
    decUser: (stored: string | null) => decryptOptional(stored, c("userToken")),
  };
}
