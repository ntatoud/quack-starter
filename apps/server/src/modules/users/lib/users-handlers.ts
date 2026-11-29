import { Api } from "@quack/contracts/api";
import { CurrentUser } from "@quack/contracts/identity/authentication";
import { Effect } from "effect";
import { HttpApiBuilder } from "effect/http-api";

import { Users } from "#/modules/users/lib/users.ts";

export const UsersHandlers = HttpApiBuilder.group(
  Api,
  "users",
  Effect.fn(function* (handlers) {
    const users = yield* Users;
    const currentUser = CurrentUser.pipe(Effect.map(({ id }) => id));

    return handlers.handleAll({
      list: ({ query }) => users.list(query),
      get: ({ params }) => users.get(params.id),
      update: ({ params, payload }) =>
        currentUser.pipe(Effect.flatMap((by) => users.update(params.id, payload, by))),
      remove: ({ params }) => currentUser.pipe(Effect.flatMap((by) => users.remove(params.id, by))),
      updateProfile: ({ payload }) =>
        currentUser.pipe(Effect.flatMap((id) => users.updateProfile(id, payload))),
      updateTimeZone: ({ payload }) =>
        currentUser.pipe(Effect.flatMap((id) => users.updateTimeZone(id, payload.timeZone))),
      completeOnboarding: ({ payload }) =>
        currentUser.pipe(Effect.flatMap((id) => users.completeOnboarding(id, payload))),
    });
  }),
);
