import { Context, Option } from "effect";
import { HttpApi } from "effect/http-api";
import { describe, expect, it, vi } from "vite-plus/test";

import { Api } from "#/api.ts";
import { Authentication } from "#/identity/authentication.ts";
import { RequiredPermission } from "#/permission.ts";

vi.setConfig({ testTimeout: 5000 });

describe("the Api", () => {
  it("declares the Permission of every endpoint behind Authentication", () => {
    expect.hasAssertions();

    const endpoints: {
      readonly behindAuthentication: boolean;
      readonly declaresPermission: boolean;
      readonly name: string;
    }[] = [];

    HttpApi.reflect(Api, {
      onEndpoint: ({ endpoint, group, middleware }) => {
        endpoints.push({
          behindAuthentication: [...middleware].some(({ key }) => key === Authentication.key),
          declaresPermission: Option.isSome(
            Context.getOption(endpoint.annotations, RequiredPermission),
          ),
          name: `${group.identifier}.${endpoint.identifier}`,
        });
      },
      onGroup: () => {
        // A group declares no Permission: only its endpoints do.
      },
    });

    const undeclared = endpoints
      .filter(({ behindAuthentication }) => behindAuthentication)
      .filter(({ declaresPermission }) => !declaresPermission);

    expect(undeclared).toStrictEqual([]);
  });
});
