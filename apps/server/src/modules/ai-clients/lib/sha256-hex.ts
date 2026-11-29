import type { Effect } from "effect";
import { Digest } from "effect/crypto";

/** How a secret handed out once (a session token, an authorization code) is stored: a leaked store opens nothing. */
export function sha256Hex(digest: Digest.Digest["Service"], secret: string): Effect.Effect<string> {
  return digest.digestHex(Digest.sha256, new TextEncoder().encode(secret));
}
