import { assert, layer } from "@effect/vitest";
import { Api } from "@quack/contracts/api";
import { Authentication, CurrentUser } from "@quack/contracts/identity/authentication";
import { Forbidden } from "@quack/contracts/identity/identity-errors";
import { Email, User, UserId } from "@quack/contracts/identity/user";
import { RequiredPermission } from "@quack/contracts/permission";
import { ConfigProvider, DateTime, Effect, Layer, Redacted } from "effect";
import { Cookies, HttpClientRequest, HttpServer } from "effect/http";
import {
  HttpApi,
  HttpApiBuilder,
  HttpApiEndpoint,
  HttpApiGroup,
  HttpApiMiddleware,
  HttpApiSchema,
  HttpApiTest,
} from "effect/http-api";

import { PendingEmailOfLinks } from "#/modules/email-change/index.ts";
import { LinkTokens } from "#/modules/link-tokens/index.ts";
import { McpCaller, Sessions, SessionsModule } from "#/modules/sessions/index.ts";
import { TestDatabase } from "#/modules/testing/index.ts";
import { Users } from "#/modules/users/index.ts";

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

const sessionCookieOf = Effect.fn(function* (email: string) {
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

const probeAs = (cookie: string) =>
  HttpApiTest.groups(ProbeApi, ["probe"]).pipe(
    Effect.provide(
      HttpApiMiddleware.layerClient(Authentication, ({ next, request }) =>
        next(HttpClientRequest.setHeader(request, "cookie", cookie)),
      ),
    ),
  );

const TestLayer = ProbeHandlers.pipe(
  Layer.provideMerge(SessionsModule),
  Layer.provide(PendingEmailOfLinks),
  Layer.provide(Sessions.layer),
  Layer.provide([Users.layer, LinkTokens.layer]),
  Layer.provideMerge(HttpServer.layerServices),
  Layer.provide(TestDatabase),
  Layer.provide(
    ConfigProvider.layer(ConfigProvider.fromUnknown({ PUBLIC_URL: "https://quack.test" })),
  ),
);

layer(TestLayer)("AuthenticationMiddleware", (it) => {
  it.effect("refuses a signed-in caller an endpoint that declares no Permission, 403", () =>
    Effect.gen(function* () {
      const probe = yield* probeAs(yield* sessionCookieOf("rosalind@example.com"));

      const opened = yield* probe.probe.open({ responseMode: "response-only" });
      const error = yield* probe.probe.undeclared().pipe(Effect.flip);
      const refused = yield* probe.probe.undeclared({ responseMode: "response-only" });

      assert.strictEqual(opened.status, 204);
      assert.deepStrictEqual(error, new Forbidden({}));
      assert.strictEqual(refused.status, 403);
    }),
  );

  it.effect(
    "takes the caller of an in-process call from McpCaller, with no cookie, and checks its Permissions",
    () =>
      Effect.gen(function* () {
        const probe = yield* probeAs("");

        const user = new User({
          id: UserId.make("mcp-caller"),
          email: Email.make("mcp-caller@example.com"),
          role: "admin",
          status: "active",
          createdAt: yield* DateTime.now,
          lastSignInAt: null,
          onboardedAt: null,
          timeZone: DateTime.zoneMakeNamedUnsafe("Europe/Paris"),
          profile: null,
        });

        const as = (permissions: ReadonlyArray<"todos:list" | "todos:write">) =>
          Effect.provideService(McpCaller, { user, permissions: new Set(permissions) });

        const allowed = yield* probe.probe
          .listTodos({ responseMode: "response-only" })
          .pipe(as(["todos:list"]));

        const error = yield* probe.probe.listTodos().pipe(as(["todos:write"]), Effect.flip);

        assert.strictEqual(allowed.status, 204);
        assert.deepStrictEqual(error, new Forbidden({ permission: "todos:list" }));
      }),
  );
});
