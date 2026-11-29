import { Api } from "@quack/contracts/api";
import { CurrentUser } from "@quack/contracts/identity/current-user";
import { Effect } from "effect";
import { HttpApiBuilder } from "effect/http-api";

import { EmailChanges } from "#/modules/email-change/lib/email-changes.ts";

export const EmailChangeHandlers = HttpApiBuilder.group(
  Api,
  "emailChange",
  Effect.fn(function* EmailChangeHandlers(handlers) {
    const emailChanges = yield* EmailChanges;

    return handlers.handleAll({
      cancelEmailChange: Effect.fn(function* cancelEmailChange() {
        const currentUser = yield* CurrentUser;

        yield* emailChanges.cancel(currentUser.id);
      }),
      confirmEmailChange: ({ payload }) => emailChanges.confirm(payload.token),
      requestEmailChange: Effect.fn(function* requestEmailChange({ payload }) {
        const currentUser = yield* CurrentUser;

        yield* emailChanges.request(currentUser.id, payload.newEmail, payload.password);
      }),
    });
  }),
);
