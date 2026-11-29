import { Effect, Layer, Redacted, Schema } from "effect";
import { HttpRouter, HttpServer } from "effect/http";
import { describe, expect, it, onTestFinished, vi } from "vite-plus/test";
import { Email } from "@quack/contracts/identity/user";
import { aUser, knownPassword } from "#/modules/testing/index.ts";
import { Routes } from "#/server.ts";
import { Storage, Config, RecordingHttpClient, jsonAs, cookieOf } from "#/server-fixtures.ts";
import type { App } from "#/server-fixtures.ts";

vi.setConfig({ testTimeout: 5000 });

const UsersPage = Schema.Struct({
  items: Schema.Array(Schema.Struct({ status: Schema.String })),
  total: Schema.Finite,
});

const admin = Email.make("admin@quack.test");

// An Admin, and Users of more than one Role and Status.
const StoredUsers = Layer.effectDiscard(
  Effect.all([aUser({ email: admin, role: "admin" }), aUser(), aUser({ status: "suspended" })]),
);

function makeSeeded(): App {
  return HttpRouter.toWebHandler(
    Layer.mergeAll(Routes, StoredUsers).pipe(
      Layer.provide([HttpServer.layerServices, Storage, Config, RecordingHttpClient]),
    ),
  );
}

/** The `usersAt` of an Admin signed in on an app of its own, with Users stored. */
async function asAdmin(): Promise<(search: string) => Promise<Response>> {
  const seeded = makeSeeded();
  onTestFinished(seeded.dispose);

  const credentials = { email: admin, password: Redacted.value(knownPassword) };

  const signInRequest = new Request("http://api.test/api/sign-in", {
    body: JSON.stringify(credentials),
    headers: { "content-type": "application/json" },
    method: "POST",
  });

  const signedIn = await seeded.handler(signInRequest);

  const cookie = cookieOf(signedIn);

  async function usersAt(search: string): Promise<Response> {
    return await seeded.handler(
      new Request(`http://api.test/api/users${search}`, { headers: { cookie } }),
    );
  }

  return usersAt;
}

describe("server routes, with Users stored", () => {
  it("answers /api/users to an Admin, sorted as the query asks, and with 400 when the query is out of bounds", async () => {
    expect.hasAssertions();

    const usersAt = await asAdmin();

    const firstPage = await usersAt("");
    expect({ body: await firstPage.json(), status: firstPage.status }).toMatchObject({
      body: { total: 3 },
      status: 200,
    });

    const outOfBounds = await Promise.all(
      Array.from(
        ["?pageSize=0", "?pageSize=101", "?pageSize=2.5", "?page=0", "?orderBy=id", "?dir=up"],
        usersAt,
      ),
    );

    const outOfBoundsStatuses = outOfBounds.map(({ status }) => status);
    expect(outOfBoundsStatuses).toStrictEqual([400, 400, 400, 400, 400, 400]);
    const byRoleDesc = await usersAt("?orderBy=role&dir=desc&pageSize=1");
    await expect(byRoleDesc.json()).resolves.toMatchObject({ items: [{ role: "user" }] });

    const suspendedPage = await usersAt("?status=suspended&pageSize=100");
    const suspended = await jsonAs(suspendedPage, UsersPage);
    const suspendedStatuses = new Set(suspended.items.map(({ status }) => status));
    expect(suspendedStatuses).toStrictEqual(new Set(["suspended"]));
    await expect(usersAt("?status=deleted")).resolves.toHaveProperty("status", 400);
  });
});
