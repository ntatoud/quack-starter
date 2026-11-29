import { Api } from "@quack/contracts/api";
import { CurrentUser } from "@quack/contracts/identity/current-user";
import { AuthorizationRequest } from "@quack/contracts/oauth/authorization-request";
import { Effect } from "effect";
import { HttpApiBuilder } from "effect/http-api";

import { AuthorizationRequests } from "#/modules/ai-clients/lib/authorization-requests.ts";
import { Grants } from "#/modules/ai-clients/lib/grants.ts";
import { clientIp } from "#/modules/sessions/index.ts";
import { CsrfTokens } from "#/modules/ai-clients/lib/csrf-tokens.ts";

export const OAuthHandlers = HttpApiBuilder.group(
  Api,
  "oauth",
  Effect.fn(function* OAuthHandlers(handlers) {
    const requests = yield* AuthorizationRequests;
    const csrf = yield* CsrfTokens;
    const grants = yield* Grants;

    return handlers.handleAll({
      approveAuthorization: Effect.fn(function* approveAuthorization({
        payload: { csrfToken, permissions, ...params },
      }) {
        yield* csrf.verify(csrfToken);
        const user = yield* CurrentUser;

        return { redirectTo: yield* requests.approve(params, permissions, user.id) };
      }),
      checkAuthorization: Effect.fn(function* checkAuthorization({ payload }) {
        const user = yield* CurrentUser;
        const prompt = yield* requests.check(payload, user.id);

        return AuthorizationRequest.make({ ...prompt, csrfToken: yield* csrf.ofSession });
      }),
      denyAuthorization: Effect.fn(function* denyAuthorization({
        payload: { csrfToken, ...params },
      }) {
        yield* csrf.verify(csrfToken);

        return { redirectTo: yield* requests.deny(params) };
      }),
      token: Effect.fn(function* token({ payload }) {
        return yield* grants.exchange(payload, yield* clientIp);
      }),
    });
  }),
);
