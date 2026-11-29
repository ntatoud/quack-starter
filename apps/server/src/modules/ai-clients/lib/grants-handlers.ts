import { Api } from "@quack/contracts/api";
import { Grant, GrantId } from "@quack/contracts/grants/grant";
import { CurrentUser } from "@quack/contracts/identity/current-user";
import { Effect } from "effect";
import { HttpApiBuilder } from "effect/http-api";

import type { Grant as StoredGrant } from "#/modules/ai-clients/lib/grant.ts";

import { Grants } from "#/modules/ai-clients/lib/grants.ts";
import { isLoopback } from "#/modules/ai-clients/lib/redirect-uri.ts";

function grantOf(grant: StoredGrant): Grant {
  return Grant.make({
    aiClient: {
      host: new URL(grant.aiClientId).hostname,
      id: grant.aiClientId,
      name: grant.aiClientName,
    },
    expiresAt: grant.expiresAt,
    id: GrantId.make(grant.id),
    lastUsedAt: grant.lastUsedAt,
    loopbackOnly: isLoopback(new URL(grant.redirectUri)),
    permissions: grant.permissions,
  });
}

export const GrantsHandlers = HttpApiBuilder.group(
  Api,
  "grants",
  Effect.fn(function* GrantsHandlers(handlers) {
    const grants = yield* Grants;

    return handlers.handleAll({
      changePermissions: Effect.fn(function* changePermissions({ params, payload }) {
        const user = yield* CurrentUser;

        return grantOf(yield* grants.changePermissions(user.id, params.id, payload.permissions));
      }),
      list: Effect.fn(function* list() {
        const user = yield* CurrentUser;

        return (yield* grants.listOf(user.id)).map((grant) => grantOf(grant));
      }),
      revoke: Effect.fn(function* revoke({ params }) {
        const user = yield* CurrentUser;

        yield* grants.revoke(user.id, params.id);
      }),
    });
  }),
);
