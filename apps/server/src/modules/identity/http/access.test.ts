import { assert, describe, it } from "@effect/vitest";
import { Authentication } from "@quack/contracts/identity/authentication";
import { RequiredPermission } from "@quack/contracts/permission";
import { Effect } from "effect";
import { HttpApiEndpoint } from "effect/http-api";

import { accessTo } from "#/modules/identity/http/access.ts";

const listUsers = HttpApiEndpoint.get("listUsers", "/users")
  .annotate(RequiredPermission, "users:list")
  .middleware(Authentication);

describe("accessTo", () => {
  const createTodo = HttpApiEndpoint.post("create", "/todos")
    .annotate(RequiredPermission, "todos:write")
    .middleware(Authentication);

  it.effect("allows a Grant that holds the Permission of the endpoint", () =>
    Effect.gen(function* () {
      assert.deepStrictEqual(yield* accessTo(createTodo, new Set(["todos:write"])), {
        _tag: "Allowed",
      });
    }),
  );

  it.effect("steps up a Grant that lacks it, asking for what it holds as well", () =>
    Effect.gen(function* () {
      assert.deepStrictEqual(yield* accessTo(createTodo, new Set(["todos:list", "todos:delete"])), {
        _tag: "StepUp",
        scope: ["todos:list", "todos:write", "todos:delete"],
      });
    }),
  );

  it.effect("refuses a Permission no Grant may hold, and an endpoint that declares nothing", () =>
    Effect.gen(function* () {
      const undeclared = HttpApiEndpoint.get("undeclared", "/undeclared").middleware(
        Authentication,
      );

      assert.deepStrictEqual(yield* accessTo(listUsers, new Set(["todos:list"])), {
        _tag: "Refused",
      });
      assert.deepStrictEqual(yield* accessTo(undeclared, new Set(["todos:list"])), {
        _tag: "Refused",
      });
    }),
  );
});
