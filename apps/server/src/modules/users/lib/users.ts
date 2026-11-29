import {
  EmailAlreadyTaken,
  Unauthenticated,
  WrongPassword,
} from "@quack/contracts/identity/identity-errors";
import { Profile } from "@quack/contracts/identity/profile";
import { User, UserId } from "@quack/contracts/identity/user";
import type { Email, Password, Role, TimeZone } from "@quack/contracts/identity/user";
import {
  CannotChangeOwnAccess,
  CannotDeleteSelf,
  UserInvited,
  UserNotFound,
} from "@quack/contracts/users/user-errors";
import { UserList } from "@quack/contracts/users/users-api";
import type {
  OnboardingPayload,
  UserChanges,
  UserListQuery,
} from "@quack/contracts/users/users-api";
import { Context, DateTime, Effect, Layer, Option, Struct } from "effect";
import { SecureRandom } from "effect/crypto";

import { hashPassword, isPasswordOf } from "#/modules/users/lib/password.ts";
import { userQueries } from "#/modules/users/lib/user-queries.ts";
import { statusSetByAdmin } from "#/modules/users/lib/user-status.ts";

// Logged: a User refused for their Status answers as an unknown one, so the log is what tells the two apart.
function whileActive(user: User): Effect.Effect<Option.Option<User>> {
  if (user.status === "active") return Effect.succeedSome(user);

  return Effect.logInfo(`Refused a User ${user.status}`).pipe(
    Effect.annotateLogs({ userId: user.id }),
    Effect.as(Option.none<User>()),
  );
}

/** Sets the name of the Profile, creating it when the User has none. A second onboarding keeps the first date. */
function onboarded(user: User, name: OnboardingPayload, at: DateTime.Utc): User {
  const blank = { avatarUrl: null, country: null, jobTitle: "", team: null };
  const profile = Profile.make(Struct.assign(Struct.assign(blank, user.profile ?? {}), name));

  return User.make(Struct.assign(user, { onboardedAt: user.onboardedAt ?? at, profile }));
}

type UserKey = { readonly id: UserId } | { readonly email: Email };

export class Users extends Context.Service<
  Users,
  {
    /** A new `active` user, signed in as they sign up. */
    readonly register: (
      email: Email,
      password: Password,
      timeZone: TimeZone,
    ) => Effect.Effect<User, EmailAlreadyTaken>;
    /**
     * The User whose password it is, while they may sign in. As slow for an email no User has: a fast answer would
     * tell that no User has it.
     */
    readonly verifyPassword: (
      email: Email,
      password: Password,
    ) => Effect.Effect<Option.Option<User>>;
    /** The signed-in User, once their current password proves that whoever holds the Session is them. */
    readonly proveCurrentPassword: (
      id: UserId,
      password: Password,
    ) => Effect.Effect<User, WrongPassword>;
    /** As `verifyPassword`, and records the sign-in of the User it finds. */
    readonly signIn: (email: Email, password: Password) => Effect.Effect<Option.Option<User>>;
    /** A User no longer `active` is found no more. */
    readonly find: (key: UserKey) => Effect.Effect<Option.Option<User>>;
    /** Whether a User of any Status has the email. */
    readonly isEmailTaken: (email: Email) => Effect.Effect<boolean>;
    readonly changePassword: (id: UserId, password: Password) => Effect.Effect<void>;
    readonly changeEmail: (id: UserId, email: Email) => Effect.Effect<void, EmailAlreadyTaken>;
    /** No endpoint makes the first Admin: the seed does, with this. */
    readonly grantRole: (id: UserId, role: Role) => Effect.Effect<void>;
    readonly list: (query: UserListQuery) => Effect.Effect<UserList>;
    readonly get: (id: UserId) => Effect.Effect<User, UserNotFound>;
    /** `by` is the Admin who asks. */
    readonly update: (
      id: UserId,
      changes: UserChanges,
      by: UserId,
    ) => Effect.Effect<User, UserNotFound | CannotChangeOwnAccess | UserInvited>;
    /** `by` is the Admin who asks. */
    readonly remove: (
      id: UserId,
      by: UserId,
    ) => Effect.Effect<void, UserNotFound | CannotDeleteSelf>;
    readonly updateProfile: (id: UserId, profile: Profile) => Effect.Effect<User, Unauthenticated>;
    readonly updateTimeZone: (
      id: UserId,
      timeZone: TimeZone,
    ) => Effect.Effect<User, Unauthenticated>;
    readonly completeOnboarding: (
      id: UserId,
      name: OnboardingPayload,
    ) => Effect.Effect<User, Unauthenticated>;
  }
>()("@quack/server/users/Users") {
  public static readonly layer = Layer.effect(
    Users,
    Effect.gen(function* layer() {
      const queries = yield* userQueries;
      const random = yield* SecureRandom.SecureRandom;

      const verifyPassword = Effect.fn("Users.verifyPassword")(function* verifyPassword(
        email: Email,
        password: Password,
      ) {
        const found = yield* queries.findByEmail(email);

        if (Option.isNone(found)) {
          // The slow step of a check, done for nothing.
          yield* hashPassword(password);

          return Option.none<User>();
        }

        const { user, passwordHash } = found.value;

        // After the password: whoever does not know it must not learn the Status of the User.
        const matches = yield* isPasswordOf(password, passwordHash);

        if (!matches) return Option.none<User>();

        return yield* whileActive(user);
      });

      // Read again rather than taken from the Current User: the write must not bring back what changed since the
      // request was authenticated.
      const amendCurrentUser = Effect.fn("Users.amendCurrentUser")(function* amendCurrentUser(
        id: UserId,
        change: (user: User) => User,
      ) {
        const found = yield* queries.findById(id);

        if (Option.isNone(found)) {
          return yield* Effect.fail(Unauthenticated.make({}));
        }

        const user = change(found.value);
        yield* queries.update(user);

        return user;
      });

      return Users.of({
        changeEmail: Effect.fn("Users.changeEmail")(function* changeEmail(id, email) {
          // Checked before it is set: a unique violation would abort the transaction the caller runs it in.
          if (Option.isSome(yield* queries.findByEmail(email))) {
            return yield* Effect.fail(EmailAlreadyTaken.make({}));
          }

          return yield* queries.setEmail(id, email);
        }),
        changePassword: Effect.fn("Users.changePassword")(function* changePassword(id, password) {
          yield* queries.setPasswordHash(id, yield* hashPassword(password));
        }),
        completeOnboarding: Effect.fn("Users.completeOnboarding")(
          function* completeOnboarding(id, name) {
            const now = yield* DateTime.now;

            return yield* amendCurrentUser(id, (user) => onboarded(user, name, now));
          },
        ),
        find: Effect.fn("Users.find")(function* find(key) {
          if ("email" in key) {
            const found = yield* queries.findByEmail(key.email);

            if (Option.isNone(found)) return Option.none<User>();

            return yield* whileActive(found.value.user);
          }

          const found = yield* queries.findById(key.id);

          if (Option.isNone(found)) return found;

          return yield* whileActive(found.value);
        }),
        get: Effect.fn("Users.get")(function* get(id) {
          const found = yield* queries.findById(id);

          if (Option.isNone(found)) {
            return yield* Effect.fail(UserNotFound.make({ id }));
          }

          return found.value;
        }),
        grantRole: Effect.fn("Users.grantRole")((id, role) => queries.setRole(id, role)),
        isEmailTaken: Effect.fn("Users.isEmailTaken")((email) =>
          Effect.map(queries.findByEmail(email), Option.isSome),
        ),
        list: Effect.fn("Users.list")(function* list(query) {
          return UserList.make(yield* queries.findAll(query));
        }),
        proveCurrentPassword: Effect.fn("Users.proveCurrentPassword")(
          function* proveCurrentPassword(id, password) {
            // Found, since their Session was.
            const user = yield* Effect.orDie(
              Effect.flatMap(queries.findById(id), (found) => Effect.fromOption(found)),
            );

            if (Option.isNone(yield* verifyPassword(user.email, password))) {
              return yield* Effect.fail(WrongPassword.make({}));
            }

            return user;
          },
        ),
        register: Effect.fn("Users.register")(function* register(email, password, timeZone) {
          const now = yield* DateTime.now;

          const user = User.make({
            createdAt: now,
            email,
            id: UserId.make(yield* random.uuidV4()),
            lastSignInAt: now,
            onboardedAt: null,
            profile: null,
            role: "user",
            status: "active",
            timeZone,
          });

          yield* queries.create(user, yield* hashPassword(password));

          return user;
        }),
        remove: Effect.fn("Users.remove")(function* remove(id, by) {
          if (id === by) return yield* Effect.fail(CannotDeleteSelf.make({}));
          const removed = yield* queries.remove(id);

          if (!removed) return yield* Effect.fail(UserNotFound.make({ id }));

          return yield* Effect.void;
        }),
        signIn: Effect.fn("Users.signIn")(function* signIn(email, password) {
          const found = yield* verifyPassword(email, password);

          if (Option.isNone(found)) return found;

          const at = yield* DateTime.now;
          yield* queries.setLastSignInAt(found.value.id, at);

          return Option.some(User.make(Struct.assign(found.value, { lastSignInAt: at })));
        }),
        update: Effect.fn("Users.update")(function* update(id, changes, by) {
          if (id === by) return yield* Effect.fail(CannotChangeOwnAccess.make({}));
          const found = yield* queries.findById(id);

          if (Option.isNone(found)) return yield* Effect.fail(UserNotFound.make({ id }));

          const withStatus = Option.match(Option.fromNullishOr(changes.status), {
            onNone: () => Option.some(found.value),
            onSome: (status) => statusSetByAdmin(found.value, status),
          });

          if (Option.isNone(withStatus)) return yield* Effect.fail(UserInvited.make({ id }));

          const user = User.make(
            Struct.assign(withStatus.value, { role: changes.role ?? found.value.role }),
          );

          yield* queries.update(user);

          return user;
        }),
        updateProfile: Effect.fn("Users.updateProfile")((id, profile) =>
          amendCurrentUser(id, (user) => User.make(Struct.assign(user, { profile }))),
        ),
        updateTimeZone: Effect.fn("Users.updateTimeZone")((id, timeZone) =>
          amendCurrentUser(id, (user) => User.make(Struct.assign(user, { timeZone }))),
        ),
        verifyPassword,
      });
    }),
  );
}
