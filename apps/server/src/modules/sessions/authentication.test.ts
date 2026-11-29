import { assert, it } from "@effect/vitest";
import { Api } from "@quack/contracts/api";
import { Authentication } from "@quack/contracts/identity/authentication";
import { CurrentUser } from "@quack/contracts/identity/current-user";
import { Forbidden } from "@quack/contracts/identity/identity-errors";
import { Email, User, UserId } from "@quack/contracts/identity/user";
import { RequiredPermission } from "@quack/contracts/permission";
import { DateTime, Effect, Layer, Redacted } from "effect";
import { Cookies, HttpClientRequest } from "effect/http";
import {
  HttpApi,
  HttpApiBuilder,
  HttpApiEndpoint,
  HttpApiGroup,
  HttpApiMiddleware,
  HttpApiSchema,
  HttpApiTest,
} from "effect/http-api";

import { McpCaller } from "#/modules/permissions/index.ts";
import { testApi } from "#/modules/testing/index.ts";

class ProbeApi extends HttpApi.make("probe").add(
  HttpApiGroup.make("probe")
    .add(
      HttpApiEndpoint.get("open", "/open", { success: HttpApiSchema.NoContent }).annotate(
        RequiredPermission,
        "none",
      ),
      HttpApiEndpoint.get("undeclared", "/undeclared", { success: HttpApiSchema.NoContent }),
      HttpApiEndpoint.get("listTodos", "/todos", { success: HttpApiSchema.NoContent }).annotate(
        RequiredPermission,
        "todos:list",
      ),
    )
    .middleware(Authentication),
) {}

const ProbeHandlers = HttpApiBuilder.group(ProbeApi, "probe", (handlers) =>
  handlers
    .handle("open", () => Effect.void)
    .handle("undeclared", () => Effect.void)
    .handle("listTodos", () => Effect.asVoid(CurrentUser)),
);

const sessionCookieOf = Effect.fn(function* sessionCookieOf(email: string) {
  const client = yield* HttpApiTest.groups(Api, ["sessions"]);

  const [, response] = yield* client.sessions.signUp({
    payload: {
      email: Email.make(email),
      password: Redacted.make("correct horse battery staple"),
      timeZone: DateTime.zoneMakeNamedUnsafe("Europe/Paris"),
    },
    responseMode: "decoded-and-response",
  });

  return Cookies.toCookieHeader(response.cookies);
});

const probeAs = Effect.fn("probeAs")(function* probeAs(cookie: string) {
  return yield* HttpApiTest.groups(ProbeApi, ["probe"]).pipe(
    Effect.provide(
      HttpApiMiddleware.layerClient(Authentication, ({ next, request }) =>
        next(HttpClientRequest.setHeader(request, "cookie", cookie)),
      ),
    ),
  );
});

const TestLayer = ProbeHandlers.pipe(Layer.provideMerge(testApi()));

/** Runs an in-process call as `user`, holding `permissions`, as `/api/mcp` runs its tools. */
function as(
  user: User,
  permissions: readonly ("todos:list" | "todos:write")[],
): <Success, Failure, Requirements>(
  effect: Effect.Effect<Success, Failure, Requirements>,
) => Effect.Effect<Success, Failure, Exclude<Requirements, McpCaller>> {
  return Effect.provideService(McpCaller, { permissions: new Set(permissions), user });
}

it.layer(TestLayer)("AuthenticationMiddleware", (test) => {
  test.effect("refuses a signed-in caller an endpoint that declares no Permission, 403", () =>
    Effect.gen(function* refusesSignedCallerEndpoint() {
      const probe = yield* probeAs(yield* sessionCookieOf("rosalind@example.com"));

      const opened = yield* probe.probe.open({ responseMode: "response-only" });
      const error = yield* probe.probe.undeclared().pipe(Effect.flip);
      const refused = yield* probe.probe.undeclared({ responseMode: "response-only" });

      assert.strictEqual(opened.status, 204);
      assert.deepStrictEqual(error, Forbidden.make({}));
      assert.strictEqual(refused.status, 403);
    }),
  );

  test.effect(
    "takes the caller of an in-process call from McpCaller, with no cookie, and checks its Permissions",
    () =>
      Effect.gen(function* takesCallerProcessCall() {
        const probe = yield* probeAs("");

        const user = User.make({
          createdAt: yield* DateTime.now,
          email: Email.make("mcp-caller@example.com"),
          id: UserId.make("mcp-caller"),
          lastSignInAt: null,
          onboardedAt: null,
          profile: null,
          role: "admin",
          status: "active",
          timeZone: DateTime.zoneMakeNamedUnsafe("Europe/Paris"),
        });

        const allowed = yield* probe.probe
          .listTodos({ responseMode: "response-only" })
          .pipe(as(user, ["todos:list"]));

        const error = yield* probe.probe.listTodos().pipe(as(user, ["todos:write"]), Effect.flip);

        assert.strictEqual(allowed.status, 204);
        assert.deepStrictEqual(error, Forbidden.make({ permission: "todos:list" }));
      }),
  );
});
