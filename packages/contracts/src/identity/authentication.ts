import { HttpApiMiddleware, HttpApiSchema, HttpApiSecurity } from "effect/http-api";

import { Forbidden, Unauthenticated } from "#/identity/identity-errors.ts";
import type { CurrentUser } from "#/identity/current-user.ts";

export const sessionCookie = HttpApiSecurity.apiKey({ key: "session", in: "cookie" });

export class Authentication extends HttpApiMiddleware.Service<
  Authentication,
  { provides: CurrentUser }
>()("@quack/contracts/identity/Authentication", {
  security: { session: sessionCookie },
  error: [
    Unauthenticated.pipe(HttpApiSchema.status(401)),
    Forbidden.pipe(HttpApiSchema.status(403)),
  ],
}) {}
