import { NodeCrypto } from "@effect/platform-node";
import { InvalidCredentials, Unauthenticated } from "@quack/contracts/identity/identity-errors";
import type { EmailAlreadyTaken, TooManyAttempts } from "@quack/contracts/identity/identity-errors";
import { UserId } from "@quack/contracts/identity/user";
import type { Email, Password, TimeZone, User } from "@quack/contracts/identity/user";
import { executor } from "@quack/effect-kysely/kysely";
import {
  Context,
  DateTime,
  Duration,
  Effect,
  Layer,
  Option,
  Redacted,
  Schema,
  Struct,
} from "effect";
import { Digest, SecureRandom } from "effect/crypto";
import { Base64Url } from "effect/encoding";
import { SqlSchema } from "effect/sql";

import { db } from "#/database/db.ts";
import { makeAttemptLimiter } from "#/modules/sessions/lib/attempt-limits.ts";
import type { AttemptCounter, ClientIp } from "#/modules/sessions/lib/attempt-limits.ts";
import { Users } from "#/modules/users/index.ts";

const sessionLifetime = Duration.days(30);

/** Under this, a request extends the Session; above it, the request writes nothing. */
const sessionExtensionThreshold = Duration.days(15);

const sessionTokenBytes = 32;

/** The token lives only in the User's cookie: a leaked table opens no Session. */
const SessionRow = Schema.Struct({
  expiresAt: Schema.DateTimeUtcFromDate,
  /** SHA-256 of the token, in hex. */
  tokenHash: Schema.String,
  userId: UserId,
});

function expiryFrom(now: DateTime.Utc): DateTime.Utc {
  return DateTime.addDuration(now, sessionLifetime);
}

/** The new end of a Session that ends at `expiresAt`, if a request at `now` extends it. */
function extensionOf(now: DateTime.Utc, expiresAt: DateTime.Utc): Option.Option<DateTime.Utc> {
  if (!Duration.isLessThan(DateTime.distance(now, expiresAt), sessionExtensionThreshold)) {
    return Option.none();
  }

  return Option.some(expiryFrom(now));
}

export interface OpenedSession {
  readonly token: Redacted.Redacted;
  readonly expiresAt: DateTime.Utc;
}

export class Sessions extends Context.Service<
  Sessions,
  {
    readonly signUp: (
      account: { readonly email: Email; readonly password: Password; readonly timeZone: TimeZone },
      ip: ClientIp,
    ) => Effect.Effect<
      { readonly user: User; readonly session: OpenedSession },
      EmailAlreadyTaken | TooManyAttempts
    >;
    readonly signIn: (
      email: Email,
      password: Password,
      ip: ClientIp,
    ) => Effect.Effect<
      { readonly user: User; readonly session: OpenedSession },
      InvalidCredentials | TooManyAttempts
    >;
    readonly signOut: (token: Redacted.Redacted) => Effect.Effect<void>;
    /** The User of the Session, while they may sign in, and its new expiry when the request extends it. */
    readonly authenticate: (
      token: Redacted.Redacted,
    ) => Effect.Effect<
      { readonly user: User; readonly extendedUntil: Option.Option<DateTime.Utc> },
      Unauthenticated
    >;
    /** Ends every Session of the User, on every device. */
    readonly endAllOf: (userId: UserId) => Effect.Effect<void>;
    /** Ends every Session of the User but the one of `kept`. */
    readonly endOthersOf: (userId: UserId, kept: Redacted.Redacted) => Effect.Effect<void>;
  }
>()("@quack/server/sessions/Sessions") {
  public static readonly layer = Layer.effect(
    Sessions,
    Effect.gen(function* layer() {
      const users = yield* Users;
      const limiter = yield* makeAttemptLimiter;
      const random = yield* SecureRandom.SecureRandom;
      const digest = yield* Digest.Digest;
      const execute = yield* executor;

      const insert = SqlSchema.void({
        Request: SessionRow,
        execute: (session) => execute(db.insertInto("sessions").values(session)),
      });

      // An UPDATE: a Session removed meanwhile, by a sign-out, stays removed.
      const extend = SqlSchema.void({
        Request: SessionRow.mapFields(Struct.pick(["tokenHash", "expiresAt"])),
        execute: ({ tokenHash, expiresAt }) =>
          execute(db.updateTable("sessions").set({ expiresAt }).where("tokenHash", "=", tokenHash)),
      });

      const findByTokenHash = SqlSchema.findOneOption({
        Request: Schema.String,
        Result: SessionRow,
        execute: (tokenHash) =>
          execute(
            db
              .selectFrom("sessions")
              .select(["tokenHash", "userId", "expiresAt"])
              .where("tokenHash", "=", tokenHash),
          ),
      });

      const remove = SqlSchema.void({
        Request: Schema.String,
        execute: (tokenHash) =>
          execute(db.deleteFrom("sessions").where("tokenHash", "=", tokenHash)),
      });

      const removeAllOf = SqlSchema.void({
        Request: UserId,
        execute: (userId) => execute(db.deleteFrom("sessions").where("userId", "=", userId)),
      });

      const removeOthersOf = SqlSchema.void({
        Request: SessionRow.mapFields(Struct.pick(["userId", "tokenHash"])),
        execute: ({ userId, tokenHash }) =>
          execute(
            db
              .deleteFrom("sessions")
              .where("userId", "=", userId)
              .where("tokenHash", "<>", tokenHash),
          ),
      });

      function hashOf(token: Redacted.Redacted): Effect.Effect<string> {
        return digest.digestHex(Digest.sha256, new TextEncoder().encode(Redacted.value(token)));
      }

      const openSession = Effect.fn("Sessions.openSession")(function* openSession(user: User) {
        const token = Redacted.make(Base64Url.encode(yield* random.randomBytes(sessionTokenBytes)));
        const expiresAt = expiryFrom(yield* DateTime.now);

        yield* insert({ expiresAt, tokenHash: yield* hashOf(token), userId: user.id }).pipe(
          Effect.orDie,
        );

        return { expiresAt, token } satisfies OpenedSession;
      });

      function end(tokenHash: string): Effect.Effect<void> {
        return remove(tokenHash).pipe(Effect.orDie);
      }

      return Sessions.of({
        authenticate: Effect.fn("Sessions.authenticate")(function* authenticate(token) {
          const now = yield* DateTime.now;
          const tokenHash = yield* hashOf(token);
          const session = yield* findByTokenHash(tokenHash).pipe(Effect.orDie);

          if (Option.isNone(session)) {
            return yield* Effect.fail(Unauthenticated.make({}));
          }

          if (DateTime.isGreaterThanOrEqualTo(now, session.value.expiresAt)) {
            // Nothing sweeps the table: a Session that has expired leaves it when it is read.
            yield* end(tokenHash);

            return yield* Effect.fail(Unauthenticated.make({}));
          }

          const user = yield* users.find({ id: session.value.userId });

          if (Option.isNone(user)) {
            // A User suspended or deleted after signing in loses their Session at their next request.
            yield* end(tokenHash);

            return yield* Effect.fail(Unauthenticated.make({}));
          }

          const extendedUntil = extensionOf(now, session.value.expiresAt);

          if (Option.isSome(extendedUntil)) {
            yield* extend({ expiresAt: extendedUntil.value, tokenHash }).pipe(Effect.orDie);
          }

          return { extendedUntil, user: user.value };
        }),
        endAllOf: Effect.fn("Sessions.endAllOf")((userId) =>
          removeAllOf(userId).pipe(Effect.orDie),
        ),
        endOthersOf: Effect.fn("Sessions.endOthersOf")(function* endOthersOf(userId, kept) {
          yield* removeOthersOf({ tokenHash: yield* hashOf(kept), userId }).pipe(Effect.orDie);
        }),
        signIn: Effect.fn("Sessions.signIn")(function* signIn(email, password, ip) {
          const failuresOfEmail: AttemptCounter = {
            limit: "signInFailuresPerEmail",
            subject: email,
          };

          const failuresOfIp: AttemptCounter = { limit: "signInFailuresPerIp", subject: ip };
          // Before the lookup and the hash, so a refusal costs nothing and says nothing of the email.
          // Counted as a failure up front: sign-ins arriving at once would all pass before the first one is counted.
          yield* limiter.take([failuresOfEmail, failuresOfIp]);

          const found = yield* users.signIn(email, password);

          if (Option.isNone(found)) {
            return yield* Effect.fail(InvalidCredentials.make({}));
          }

          // The address only gives this attempt back: signing into one's own account must not clear
          // the failures on the emails of others.
          yield* limiter.reset(failuresOfEmail);
          yield* limiter.giveBack(failuresOfIp);
          const user = found.value;

          return { session: yield* openSession(user), user };
        }),
        signOut: Effect.fn("Sessions.signOut")(function* signOut(token) {
          yield* end(yield* hashOf(token));
        }),
        signUp: Effect.fn("Sessions.signUp")(function* signUp({ email, password, timeZone }, ip) {
          // Counted before it is known to succeed: one that fails costs a hash, and tells whether a User has the email.
          yield* limiter.take([{ limit: "signUpsPerIp", subject: ip }]);
          const user = yield* users.register(email, password, timeZone);

          return { session: yield* openSession(user), user };
        }),
      });
    }),
  ).pipe(Layer.provide([NodeCrypto.layerSecureRandom, NodeCrypto.layerDigest]));
}
