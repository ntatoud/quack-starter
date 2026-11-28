import { WrongPassword } from "@quack/contracts/identity/identity-errors";
import type { Password, UserId } from "@quack/contracts/identity/user";
import { Effect, Option } from "effect";

import type { Users } from "#/modules/users/index.ts";

/** The Current User, once their current password proves that whoever holds the Session is them. */
export const proveCurrentPassword = Effect.fn("proveCurrentPassword")(function* (
  users: Users["Service"],
  userId: UserId,
  password: Password,
) {
  // Found, since their Session was.
  const user = yield* Effect.orDie(
    Effect.flatMap(users.find({ id: userId }), (found) => Effect.fromOption(found)),
  );

  if (Option.isNone(yield* users.verifyPassword(user.email, password))) {
    return yield* new WrongPassword();
  }

  return user;
});
