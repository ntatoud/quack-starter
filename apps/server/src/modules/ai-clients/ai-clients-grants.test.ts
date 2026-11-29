import { assert, it } from "@effect/vitest";
import { AiClientId, GrantId } from "@quack/contracts/grants/grant";
import type { Grant } from "@quack/contracts/grants/grant";
import type { GrantNotFound, PermissionNotGrantable } from "@quack/contracts/grants/grant-errors";
import type { Permission } from "@quack/contracts/permission";
import { DateTime, Duration, Effect } from "effect";
import { TestClock } from "effect/testing";
import { grantModelWalks, isLive } from "#/modules/ai-clients/grant-model.ts";
import {
  anAiClient,
  requestOf,
  aSignedInUser,
  client,
  as,
  listGrants,
  grantListed,
  withApi,
  token,
  tokenRefusal,
  approvedCode,
  permissionsOf,
  opens,
  tokensOfANewAiClient,
  refreshing,
  answerOf,
} from "#/modules/ai-clients/ai-clients-fixtures.ts";
import type {
  CallError,
  CheckError,
  DecisionError,
  ExchangeError,
  Browser,
} from "#/modules/ai-clients/ai-clients-fixtures.ts";

/** What a step of the Grant's model answers, as `answerOf` names it. */
type Answer<Failure> = Effect.Effect<string, Failure, Browser>;

function revokeGrant(id: GrantId): Effect.Effect<void, CallError | GrantNotFound, Browser> {
  return client.pipe(Effect.flatMap((api) => api.grants.revoke({ params: { id } })));
}

function changePermissions(
  id: GrantId,
  permissions: readonly [Permission, ...Permission[]],
): Effect.Effect<Grant, CallError | GrantNotFound | PermissionNotGrantable, Browser> {
  return client.pipe(
    Effect.flatMap((api) =>
      api.grants.changePermissions({ params: { id }, payload: { permissions } }),
    ),
  );
}

// Under the Session's extension threshold, so a call at each step extends the Session before it ends.
const step = Duration.days(14);

/** Lets `days` pass for the User, who calls their settings at least every two weeks: their Session lasts. */
function daysLater(days: number): Effect.Effect<void, CallError, Browser> {
  return Effect.gen(function* runDaysLater() {
    for (let left = Duration.days(days); Duration.isGreaterThan(left, Duration.zero);) {
      const next = Duration.min(left, step);
      yield* listGrants;
      yield* TestClock.adjust(next);
      left = Duration.subtract(left, next);
    }
  });
}

/** Whether the last token of `issued` opens, and `false` when none was issued. */
function lastOpens(issued: readonly { readonly access_token: string }[]): ReturnType<typeof opens> {
  const last = issued.at(-1);

  if (last === undefined) {
    return Effect.succeed(false);
  }

  return opens(last.access_token);
}

it.effect("lists the Grants of the Current User, as the AI Clients section shows them", () =>
  Effect.gen(function* listsGrantsCurrentUser() {
    const clientId = anAiClient();
    const now = yield* DateTime.now;
    yield* approvedCode(requestOf(clientId));

    const grant = yield* grantListed(clientId);

    assert.deepStrictEqual(
      grant && {
        aiClient: grant.aiClient,
        expiresAt: grant.expiresAt,
        lastUsedAt: grant.lastUsedAt,
        loopbackOnly: grant.loopbackOnly,
        permissions: grant.permissions,
      },
      {
        aiClient: {
          host: new URL(clientId).hostname,
          id: AiClientId.make(clientId),
          name: "Claude",
        },
        expiresAt: DateTime.add(now, { days: 30 }),
        lastUsedAt: null,
        loopbackOnly: false,
        permissions: ["todos:list", "todos:write"],
      },
    );
  }).pipe(withApi()),
);

it.effect("says when an AI Client comes back on this machine", () =>
  Effect.gen(function* saysWhenAIClient() {
    const clientId = anAiClient({ redirect_uris: ["http://localhost/callback"] });
    yield* approvedCode(requestOf(clientId, { redirect_uri: "http://localhost:51234/callback" }));

    assert.isTrue((yield* grantListed(clientId))?.loopbackOnly);
  }).pipe(withApi()),
);

it.effect("lists no Grant of another User, and no expired one", () =>
  Effect.gen(function* listsNoGrantAnother() {
    const expiring = anAiClient();
    const live = anAiClient();
    const others = anAiClient();
    yield* approvedCode(requestOf(expiring));
    yield* daysLater(15);
    yield* approvedCode(requestOf(live));
    yield* approvedCode(requestOf(others)).pipe(as(yield* aSignedInUser));

    yield* daysLater(15);

    assert.deepStrictEqual(
      (yield* listGrants).map(({ aiClient }) => aiClient.id),
      [live],
    );
  }).pipe(withApi()),
);

it.effect("lists the Grants last used first, then those never used", () =>
  Effect.gen(function* listsGrantsLastUsed() {
    const first = yield* tokensOfANewAiClient();
    const second = yield* tokensOfANewAiClient();
    const never = yield* tokensOfANewAiClient();

    yield* opens(second.access_token);
    yield* TestClock.adjust("1 minute");
    yield* opens(first.access_token);

    assert.deepStrictEqual(
      (yield* listGrants).map(({ aiClient }) => aiClient.id),
      [first.clientId, second.clientId, never.clientId],
    );
  }).pipe(withApi()),
);

it.effect("approving the AI Client again keeps when its Grant was last used", () =>
  Effect.gen(function* approvingAIClientAgain() {
    const tokens = yield* tokensOfANewAiClient();
    const used = yield* DateTime.now;
    yield* opens(tokens.access_token);
    yield* TestClock.adjust("1 minute");

    yield* approvedCode(requestOf(tokens.clientId));

    assert.deepStrictEqual((yield* grantListed(tokens.clientId))?.lastUsedAt, used);
  }).pipe(withApi()),
);

it.effect("tells when the AI Client last used its Grant, to the minute", () =>
  Effect.gen(function* tellsWhenAIClient() {
    const tokens = yield* tokensOfANewAiClient();
    const first = yield* DateTime.now;

    yield* opens(tokens.access_token);
    assert.deepStrictEqual((yield* grantListed(tokens.clientId))?.lastUsedAt, first);

    yield* TestClock.adjust("59 seconds");
    yield* opens(tokens.access_token);
    assert.deepStrictEqual((yield* grantListed(tokens.clientId))?.lastUsedAt, first);

    yield* TestClock.adjust("1 second");
    yield* opens(tokens.access_token);
    assert.deepStrictEqual(
      (yield* grantListed(tokens.clientId))?.lastUsedAt,
      DateTime.add(first, { minutes: 1 }),
    );
  }).pipe(withApi()),
);

it.effect("revoking a Grant cuts its AI Client off at once", () =>
  Effect.gen(function* revokingGrantCutsAI() {
    const tokens = yield* tokensOfANewAiClient();
    const grant = yield* grantListed(tokens.clientId);

    yield* revokeGrant(grant?.id ?? GrantId.make(""));

    assert.isUndefined(yield* grantListed(tokens.clientId));
    assert.isFalse(yield* opens(tokens.access_token));
    assert.strictEqual(yield* tokenRefusal(refreshing(tokens)), "invalid_grant");
  }).pipe(withApi()),
);

it.effect(
  "revoking one Grant, or approving its AI Client again, leaves the User's other Grants be",
  () =>
    Effect.gen(function* revokingOneGrantOr() {
      const revoked = yield* tokensOfANewAiClient();
      const approvedAgain = yield* tokensOfANewAiClient();
      const other = yield* tokensOfANewAiClient();

      yield* revokeGrant((yield* grantListed(revoked.clientId))?.id ?? GrantId.make(""));
      yield* approvedCode(requestOf(approvedAgain.clientId));

      assert.isFalse(yield* opens(approvedAgain.access_token));
      assert.isTrue(yield* opens(other.access_token));
      const refreshed = yield* token(refreshing(other));

      assert.isTrue(yield* opens(refreshed.access_token));
    }).pipe(withApi()),
);

it.effect("a refresh racing the revocation of its Grant leaves no token that opens", () =>
  Effect.gen(function* refreshRacingRevocationGrant() {
    const tokens = yield* tokensOfANewAiClient();
    const id = (yield* grantListed(tokens.clientId))?.id ?? GrantId.make("");
    const refreshed: string[] = [];

    yield* Effect.all(
      [
        revokeGrant(id),
        answerOf(refreshing(tokens), ({ access_token }) => {
          refreshed.push(access_token);
        }),
      ],
      { concurrency: "unbounded" },
    );

    assert.isUndefined(yield* grantListed(tokens.clientId));
    assert.isFalse(yield* opens(tokens.access_token));

    for (const access of refreshed) {
      assert.isFalse(yield* opens(access));
    }
  }).pipe(withApi()),
);

it.effect("refuses to revoke a Grant of another User, and leaves it be", () =>
  Effect.gen(function* refusesRevokeGrantAnother() {
    const another = yield* aSignedInUser;
    const clientId = anAiClient();
    yield* approvedCode(requestOf(clientId)).pipe(as(another));
    const others = yield* grantListed(clientId).pipe(as(another));

    for (const id of [others?.id ?? GrantId.make(""), GrantId.make("unknown")]) {
      const error = yield* Effect.flip(revokeGrant(id));
      assert.strictEqual(error._tag, "GrantNotFound");
    }

    assert.deepStrictEqual(yield* grantListed(clientId).pipe(as(another)), others);
  }).pipe(withApi()),
);

it.effect(
  "removing Permissions of a Grant takes them from its tokens at once, and from those of a refresh",
  () =>
    Effect.gen(function* removingPermissionsGrantTakes() {
      const tokens = yield* tokensOfANewAiClient("todos:list todos:write todos:delete");
      const grant = yield* grantListed(tokens.clientId);

      const changed = yield* changePermissions(grant?.id ?? GrantId.make(""), [
        "todos:list",
        "todos:write",
      ]);

      assert.deepStrictEqual(changed.permissions, ["todos:list", "todos:write"]);
      assert.deepStrictEqual((yield* grantListed(tokens.clientId))?.permissions, [
        "todos:list",
        "todos:write",
      ]);
      assert.deepStrictEqual(yield* permissionsOf(tokens.access_token), [
        "todos:list",
        "todos:write",
      ]);

      const refreshed = yield* token(refreshing(tokens));

      assert.strictEqual(refreshed.scope, "todos:list todos:write");
    }).pipe(withApi()),
);

it.effect(
  "adding Permissions to a Grant gives them to its tokens at once, and to those of a refresh",
  () =>
    Effect.gen(function* addingPermissionsGrantGives() {
      const tokens = yield* tokensOfANewAiClient("todos:list");
      const grant = yield* grantListed(tokens.clientId);

      const changed = yield* changePermissions(grant?.id ?? GrantId.make(""), [
        "todos:delete",
        "todos:list",
      ]);

      assert.deepStrictEqual(changed.permissions, ["todos:list", "todos:delete"]);
      assert.deepStrictEqual(yield* permissionsOf(tokens.access_token), [
        "todos:delete",
        "todos:list",
      ]);

      const refreshed = yield* token(refreshing(tokens));

      assert.strictEqual(refreshed.scope, "todos:list todos:delete");
    }).pipe(withApi()),
);

it.effect("refuses to give a Grant a Permission no Grant may hold, and leaves it be", () =>
  Effect.gen(function* refusesGiveGrantPermission() {
    const tokens = yield* tokensOfANewAiClient("todos:list todos:write");
    const id = (yield* grantListed(tokens.clientId))?.id ?? GrantId.make("");

    const error = yield* Effect.flip(changePermissions(id, ["todos:list", "users:list"]));

    assert.include(error, { _tag: "PermissionNotGrantable", permission: "users:list" });
    assert.deepStrictEqual((yield* grantListed(tokens.clientId))?.permissions, [
      "todos:list",
      "todos:write",
    ]);
  }).pipe(withApi()),
);

it.effect("refuses to change a Grant of another User, an expired one, or an unknown one", () =>
  Effect.gen(function* refusesChangeGrantAnother() {
    const another = yield* aSignedInUser;
    const ofAnother = anAiClient();
    yield* approvedCode(requestOf(ofAnother)).pipe(as(another));
    const others = yield* grantListed(ofAnother).pipe(as(another));
    const expiring = anAiClient();
    yield* approvedCode(requestOf(expiring));
    const expired = yield* grantListed(expiring);

    const emptyGrantId = GrantId.make("");

    function notFound(
      id: GrantId | undefined,
    ): Effect.Effect<(CallError | GrantNotFound | PermissionNotGrantable)["_tag"], Grant, Browser> {
      return Effect.map(
        Effect.flip(changePermissions(id ?? emptyGrantId, ["todos:list"])),
        ({ _tag }) => _tag,
      );
    }

    assert.strictEqual(yield* notFound(others?.id), "GrantNotFound");
    assert.strictEqual(yield* notFound(GrantId.make("unknown")), "GrantNotFound");
    assert.deepStrictEqual(yield* grantListed(ofAnother).pipe(as(another)), others);

    yield* daysLater(30);

    assert.strictEqual(yield* notFound(expired?.id), "GrantNotFound");
  }).pipe(withApi()),
);

it.effect("the Grant of an AI Client answers every transition of its model as the model does", () =>
  Effect.gen(function* grantAIClientAnswers() {
    for (const walk of grantModelWalks) {
      const clientId = anAiClient();
      const issued: { readonly access_token: string; readonly refresh_token: string }[] = [];
      let replaced = "";
      const taken: string[] = [];

      const steps = {
        approve: (): Answer<CheckError | DecisionError | ExchangeError> =>
          Effect.flatMap(approvedCode(requestOf(clientId)), (exchange) =>
            answerOf(exchange, (received) => {
              issued.push(received);
            }),
          ),
        expire: (): Answer<CallError> => daysLater(30).pipe(Effect.as("ok")),
        refresh: (): Answer<ExchangeError> => {
          const current = issued.at(-1)?.refresh_token ?? "";

          return answerOf(refreshing({ clientId, refresh_token: current }), (received) => {
            issued.push(received);
            replaced = current;
          });
        },
        replay: (): Answer<ExchangeError> =>
          answerOf(refreshing({ clientId, refresh_token: replaced })),
        revoke: (): Answer<CallError | GrantNotFound> =>
          Effect.flatMap(grantListed(clientId), (grant) =>
            revokeGrant(grant?.id ?? GrantId.make("")),
          ).pipe(Effect.as("ok")),
      };

      for (const { event, state } of walk) {
        taken.push(event.type);
        const answer = yield* steps[event.type]();

        assert.deepStrictEqual(
          {
            answer,
            listed: (yield* grantListed(clientId)) !== undefined,
            opens: yield* lastOpens(issued),
          },
          { answer: state.context.answer, listed: isLive(state), opens: isLive(state) },
          taken.join(" → "),
        );
      }
    }
  }).pipe(withApi()),
);
