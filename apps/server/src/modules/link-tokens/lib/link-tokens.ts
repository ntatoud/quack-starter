import { NodeCrypto } from "@effect/platform-node";
import { Email, UserId } from "@quack/contracts/identity/user";
import { executor } from "@quack/effect-kysely/kysely";
import { Context, DateTime, Duration, Effect, Layer, Option, Schema, Struct } from "effect";
import { Digest, SecureRandom } from "effect/crypto";
import { Base64Url } from "effect/encoding";
import { SqlSchema } from "effect/sql";

import { ServerConfig } from "#/config.ts";
import { db } from "#/database/db.ts";

/** What a link sent by email lets its holder do, once. */
const LinkPurpose = Schema.Literals(["password_reset", "email_change"]);

const linkTokenBytes = 32;

/** The token lives only in the email: a leaked table opens no link. */
const LinkTokenRow = Schema.Struct({
  expiresAt: Schema.DateTimeUtcFromDate,
  /** The email an `email_change` link makes the User's; `null` for any other purpose. */
  newEmail: Schema.NullOr(Email),
  purpose: LinkPurpose,
  /** SHA-256 of the token, in hex. */
  tokenHash: Schema.String,
  userId: UserId,
});

type LinkTokenRow = typeof LinkTokenRow.Type;

const OfUser = LinkTokenRow.mapFields(Struct.pick(["userId", "purpose"]));

function linkOf(row: LinkTokenRow, now: DateTime.Utc): Option.Option<Link> {
  if (DateTime.isGreaterThanOrEqualTo(now, row.expiresAt)) return Option.none();

  return Option.some({ newEmail: row.newEmail, userId: row.userId });
}

const linkNow = Effect.fnUntraced(function* linkNow(row: Option.Option<LinkTokenRow>) {
  const now = yield* DateTime.now;

  return row.pipe(Option.flatMap((found) => linkOf(found, now)));
});

/** The link to issue: its purpose, and for an `email_change`, the email the link makes the User's. */
type LinkRequest =
  | { readonly purpose: "password_reset"; readonly newEmail?: never }
  | { readonly purpose: "email_change"; readonly newEmail: Email };

export type LinkPurpose = typeof LinkPurpose.Type;

/** How long a link works after it is issued. */
export const linkLifetime: Record<LinkPurpose, Duration.Duration> = {
  email_change: Duration.hours(24),
  password_reset: Duration.hours(1),
};

export interface Link {
  readonly userId: UserId;
  readonly newEmail: Email | null;
}

export class LinkTokens extends Context.Service<
  LinkTokens,
  {
    /**
     * The URL of a page of the web app, at `pathname`, with a fresh token. Replaces the User's link of the same
     * `purpose`: a User has one link of each at a time, and asking again makes the earlier one useless.
     */
    readonly issue: (userId: UserId, link: LinkRequest, pathname: string) => Effect.Effect<string>;
    /**
     * Spends the link of the token, so it is used once, even by two requests at once. Finds only a link of
     * `purpose`, still working. An expired link is spent all the same.
     */
    readonly redeem: (token: string, purpose: LinkPurpose) => Effect.Effect<Option.Option<Link>>;
    /** The User's link of `purpose`, left in place, while it still works. */
    readonly pending: (userId: UserId, purpose: LinkPurpose) => Effect.Effect<Option.Option<Link>>;
    readonly cancel: (userId: UserId, purpose: LinkPurpose) => Effect.Effect<void>;
  }
>()("@quack/server/link-tokens/LinkTokens") {
  public static readonly layer = Layer.effect(
    LinkTokens,
    Effect.gen(function* layer() {
      const random = yield* SecureRandom.SecureRandom;
      const digest = yield* Digest.Digest;
      const execute = yield* executor;

      function sha256Hex(token: string): Effect.Effect<string> {
        return digest.digestHex(Digest.sha256, new TextEncoder().encode(token));
      }

      // One statement replaces the User's link, so two requests at once still leave one.
      const upsert = SqlSchema.void({
        Request: LinkTokenRow,
        execute: (link) =>
          execute(
            db
              .insertInto("linkTokens")
              .values(link)
              .onConflict((conflict) =>
                conflict.constraint("linkTokens_user_id_purpose_key").doUpdateSet((eb) => ({
                  expiresAt: eb.ref("excluded.expiresAt"),
                  newEmail: eb.ref("excluded.newEmail"),
                  tokenHash: eb.ref("excluded.tokenHash"),
                })),
              ),
          ),
      });

      // One statement finds and removes the link, so two requests with it never both find it.
      const take = SqlSchema.findOneOption({
        Request: LinkTokenRow.mapFields(Struct.pick(["tokenHash", "purpose"])),
        Result: LinkTokenRow,
        execute: ({ tokenHash, purpose }) =>
          execute(
            db
              .deleteFrom("linkTokens")
              .where("tokenHash", "=", tokenHash)
              .where("purpose", "=", purpose)
              .returningAll(),
          ),
      });

      const findOf = SqlSchema.findOneOption({
        Request: OfUser,
        Result: LinkTokenRow,
        execute: ({ userId, purpose }) =>
          execute(
            db
              .selectFrom("linkTokens")
              .selectAll()
              .where("userId", "=", userId)
              .where("purpose", "=", purpose),
          ),
      });

      const removeOf = SqlSchema.void({
        Request: OfUser,
        execute: ({ userId, purpose }) =>
          execute(
            db.deleteFrom("linkTokens").where("userId", "=", userId).where("purpose", "=", purpose),
          ),
      });

      return LinkTokens.of({
        cancel: Effect.fn("LinkTokens.cancel")((userId, purpose) =>
          removeOf({ purpose, userId }).pipe(Effect.orDie),
        ),
        issue: Effect.fn("LinkTokens.issue")(function* issue(userId, link, pathname) {
          // Read when a link is made, not with the Layer: the seed, which makes none, runs without PUBLIC_URL.
          const publicOrigin = yield* Effect.orDie(ServerConfig.publicOrigin);
          const token = Base64Url.encode(yield* random.randomBytes(linkTokenBytes));

          yield* upsert({
            expiresAt: DateTime.addDuration(yield* DateTime.now, linkLifetime[link.purpose]),
            newEmail: link.newEmail ?? null,
            purpose: link.purpose,
            tokenHash: yield* sha256Hex(token),
            userId,
          }).pipe(Effect.orDie);

          const url = new URL(pathname, publicOrigin);
          url.searchParams.set("token", token);

          return url.href;
        }),
        pending: Effect.fn("LinkTokens.pending")(function* pending(userId, purpose) {
          const row = yield* findOf({ purpose, userId }).pipe(Effect.orDie);

          return yield* linkNow(row);
        }),
        redeem: Effect.fn("LinkTokens.redeem")(function* redeem(token, purpose) {
          const tokenHash = yield* sha256Hex(token);
          const row = yield* take({ purpose, tokenHash }).pipe(Effect.orDie);

          return yield* linkNow(row);
        }),
      });
    }),
  ).pipe(Layer.provide([NodeCrypto.layerSecureRandom, NodeCrypto.layerDigest]));
}
