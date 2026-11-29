import { NodeCrypto } from "@effect/platform-node";
import type { Password } from "@quack/contracts/identity/user";
import { Effect, Option, Redacted, Result } from "effect";
import { Kdf, Mac, SecureRandom } from "effect/crypto";
import { Base64 } from "effect/encoding";

interface Costs {
  /** KiB. */
  readonly memory: number;
  readonly passes: number;
  readonly parallelism: number;
}

/** The costs OWASP recommends for argon2id: 19 MiB of memory, 2 passes, 1 lane. */
const currentCosts: Costs = { memory: 19_456, parallelism: 1, passes: 2 };
const saltLength = 16;
const tagLength = 32;

interface Argon2Hash {
  readonly costs: Costs;
  readonly salt: Uint8Array;
  readonly tag: Uint8Array;
}

// The base64 of a PHC string has no padding.
function encodeBase64(bytes: Uint8Array): string {
  return Base64.encode(bytes).replace(/[=]+$/u, "");
}

function decodeBase64(text: string): Uint8Array | undefined {
  const padded = text.padEnd(Math.ceil(text.length / 4) * 4, "=");

  return Result.getOrUndefined(Base64.decode(padded));
}

/** `$argon2id$v=19$m=19456,t=2,p=1$<salt>$<tag>`. */
function formatPhc({ costs, salt, tag }: Argon2Hash): string {
  return (
    `$argon2id$v=19$m=${costs.memory},t=${costs.passes},p=${costs.parallelism}` +
    `$${encodeBase64(salt)}$${encodeBase64(tag)}`
  );
}

const phc =
  /^\$argon2id\$v=19\$m=(?<memory>\d+),t=(?<passes>\d+),p=(?<parallelism>\d+)\$(?<salt>[A-Za-z0-9+/]+)\$(?<tag>[A-Za-z0-9+/]+)$/u;

function parsePhc(hash: string): Option.Option<Argon2Hash> {
  const match = phc.exec(hash);

  if (match === null) return Option.none();
  const { memory = "", passes = "", parallelism = "", salt = "", tag = "" } = match.groups ?? {};
  const saltBytes = decodeBase64(salt);
  const tagBytes = decodeBase64(tag);

  if (saltBytes === undefined || tagBytes === undefined) return Option.none();

  return Option.some({
    costs: { memory: Number(memory), parallelism: Number(parallelism), passes: Number(passes) },
    salt: saltBytes,
    tag: tagBytes,
  });
}

// A failure here is a runtime without Argon2id or a cost out of bounds: a defect, not a wrong password.
const derive = Effect.fnUntraced(function* derive(
  password: Password,
  {
    costs,
    length,
    salt,
  }: { readonly costs: Costs; readonly length: number; readonly salt: Uint8Array },
) {
  const kdf = yield* Kdf.Kdf;

  return yield* kdf
    .derive(Kdf.argon2id(costs), new TextEncoder().encode(Redacted.value(password)), {
      length,
      salt,
    })
    .pipe(Effect.orDie);
});

// Node's crypto, provided here: hashing stays inside this module, and no caller provides it again.
const nodeCrypto = Effect.provide([NodeCrypto.layerKdf, NodeCrypto.layerSecureRandom]);

// The costs travel in the PHC string, so they can be raised without breaking stored hashes.
export const hashPassword = Effect.fn("hashPassword")(function* hashPassword(password: Password) {
  const random = yield* SecureRandom.SecureRandom;
  const salt = yield* random.randomBytes(saltLength);
  const tag = yield* derive(password, { costs: currentCosts, length: tagLength, salt });

  return formatPhc({ costs: currentCosts, salt, tag });
}, nodeCrypto);

/** A hash this module cannot read is `false`, not an error. */
export const isPasswordOf = Effect.fn("isPasswordOf")(function* isPasswordOf(
  password: Password,
  storedHash: string,
) {
  const stored = parsePhc(storedHash);

  if (Option.isNone(stored)) return false;
  const { costs, salt, tag } = stored.value;
  const derived = yield* derive(password, { costs, length: tag.length, salt });

  return Mac.timingSafeEqual(derived, tag);
}, nodeCrypto);
