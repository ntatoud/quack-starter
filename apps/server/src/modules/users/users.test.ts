import { assert, it } from "@effect/vitest";
import type { Team } from "@quack/contracts/identity/profile";
import type { Email, Role, User, UserStatus } from "@quack/contracts/identity/user";
import type { UserOrder } from "@quack/contracts/users/users-api";
import { Effect } from "effect";
import { UsersApi, fiveUsers, firstPage } from "#/modules/users/users-fixtures.ts";
import type { CallError } from "#/modules/users/users-fixtures.ts";

interface EmailsPage {
  readonly emails: readonly Email[];
  readonly total: number;
}

function emailsOf(...list: readonly User[]): Email[] {
  return list.map(({ email }) => email);
}

function emailsSortedOf(...list: readonly User[]): Email[] {
  return emailsOf(...list).toSorted();
}

it.effect("lists every User for an admin, sorted by email, with their total", () =>
  Effect.gen(function* listsEveryUserAdmin() {
    const { client, ...users } = yield* fiveUsers;

    const page = yield* client.users.list({ query: firstPage });

    assert.strictEqual(page.total, 5);
    assert.deepStrictEqual(
      page.items.map(({ email }) => email),
      emailsSortedOf(...Object.values(users)),
    );
  }).pipe(Effect.provide(UsersApi)),
);

it.effect("pages the Users: the last page is partial, a page beyond it is empty", () =>
  Effect.gen(function* pagesUsersLastPage() {
    const { client, ...users } = yield* fiveUsers;
    const sorted = emailsSortedOf(...Object.values(users));

    function pageOf(page: number): Effect.Effect<EmailsPage, CallError> {
      return client.users
        .list({ query: { ...firstPage, page, pageSize: 2 } })
        .pipe(
          Effect.map(({ items, total }) => ({ emails: items.map(({ email }) => email), total })),
        );
    }

    assert.deepStrictEqual(yield* pageOf(1), { emails: sorted.slice(0, 2), total: 5 });
    assert.deepStrictEqual(yield* pageOf(2), { emails: sorted.slice(2, 4), total: 5 });
    assert.deepStrictEqual(yield* pageOf(3), { emails: sorted.slice(4), total: 5 });
    assert.deepStrictEqual(yield* pageOf(4), { emails: [], total: 5 });
  }).pipe(Effect.provide(UsersApi)),
);

it.effect("sorts by the field and in the direction asked, ties by email, ascending", () =>
  Effect.gen(function* sortsFieldDirectionAsked() {
    const { client, grace, ...others } = yield* fiveUsers;
    const sorted = emailsSortedOf(grace, ...Object.values(others));
    const userEmails = emailsSortedOf(...Object.values(others));

    function emailsBy(
      orderBy: "email" | "role",
      dir: "asc" | "desc",
    ): Effect.Effect<Email[], CallError> {
      return client.users
        .list({ query: { ...firstPage, dir, orderBy } })
        .pipe(Effect.map(({ items }) => items.map(({ email }) => email)));
    }

    assert.deepStrictEqual(yield* emailsBy("email", "desc"), sorted.toReversed());
    assert.deepStrictEqual(yield* emailsBy("role", "asc"), [grace.email, ...userEmails]);
    assert.deepStrictEqual(yield* emailsBy("role", "desc"), [...userEmails, grace.email]);
  }).pipe(Effect.provide(UsersApi)),
);

it.effect("keeps the Users whose email or full name contains the search, whatever its case", () =>
  Effect.gen(function* keepsUsersWhoseEmail() {
    const { client, ada, barbara, edsger, linus } = yield* fiveUsers;

    function search(text: string, page = 1): Effect.Effect<EmailsPage, CallError> {
      return client.users
        .list({ query: { ...firstPage, page, pageSize: 1, search: text } })
        .pipe(
          Effect.map(({ items, total }) => ({ emails: items.map(({ email }) => email), total })),
        );
    }

    assert.deepStrictEqual(yield* search(" R"), { emails: [barbara.email], total: 4 });
    assert.deepStrictEqual(yield* search(" R", 2), { emails: [edsger.email], total: 4 });
    assert.deepStrictEqual(yield* search("LINUS@"), { emails: [linus.email], total: 1 });
    assert.deepStrictEqual(yield* search("Ada Love"), { emails: [ada.email], total: 1 });
    assert.deepStrictEqual(yield* search("torvalds"), { emails: [linus.email], total: 1 });
    assert.deepStrictEqual(yield* search("nobody"), { emails: [], total: 0 });
    assert.deepStrictEqual(yield* search(""), { emails: [ada.email], total: 5 });
  }).pipe(Effect.provide(UsersApi)),
);

it.effect("keeps the Users of the Role asked, along with the search", () =>
  Effect.gen(function* keepsUsersRoleAsked() {
    const { client, grace, ada, edsger, linus } = yield* fiveUsers;

    function filter(query: {
      readonly role: Role;
      readonly search?: string;
    }): Effect.Effect<EmailsPage, CallError> {
      return client.users
        .list({ query: { ...firstPage, ...query } })
        .pipe(
          Effect.map(({ items, total }) => ({ emails: items.map(({ email }) => email), total })),
        );
    }

    assert.deepStrictEqual(yield* filter({ role: "admin" }), { emails: [grace.email], total: 1 });
    assert.deepStrictEqual(yield* filter({ role: "user", search: "d" }), {
      emails: emailsOf(ada, edsger, linus),
      total: 3,
    });
    assert.deepStrictEqual(yield* filter({ role: "admin", search: "ada" }), {
      emails: [],
      total: 0,
    });
  }).pipe(Effect.provide(UsersApi)),
);

it.effect("sorts by status, then by email", () =>
  Effect.gen(function* sortsStatusThenEmail() {
    const { client, grace, ada, edsger, linus, barbara } = yield* fiveUsers;

    const page = yield* client.users.list({
      query: { ...firstPage, dir: "desc", orderBy: "status" },
    });

    assert.deepStrictEqual(
      page.items.map(({ email }) => email),
      emailsOf(linus, edsger, ada, barbara, grace),
    );
  }).pipe(Effect.provide(UsersApi)),
);

it.effect("sorts by a date, and puts the Users who have none last in either direction", () =>
  Effect.gen(function* sortsDatePutsUsers() {
    const { client, grace, ada, edsger, linus, barbara } = yield* fiveUsers;

    function emailsBy(
      orderBy: "createdAt" | "lastSignInAt",
      dir: "asc" | "desc",
    ): Effect.Effect<Email[], CallError> {
      return client.users
        .list({ query: { ...firstPage, dir, orderBy } })
        .pipe(Effect.map(({ items }) => items.map(({ email }) => email)));
    }

    assert.deepStrictEqual(
      yield* emailsBy("lastSignInAt", "desc"),
      emailsOf(grace, ada, barbara, linus, edsger),
    );
    assert.deepStrictEqual(
      yield* emailsBy("lastSignInAt", "asc"),
      emailsOf(linus, barbara, ada, grace, edsger),
    );
    assert.deepStrictEqual(
      yield* emailsBy("createdAt", "asc"),
      emailsOf(grace, ada, linus, barbara, edsger),
    );
  }).pipe(Effect.provide(UsersApi)),
);

it.effect("keeps the Users of the status asked", () =>
  Effect.gen(function* keepsUsersStatusAsked() {
    const { client, grace, ada, linus, barbara } = yield* fiveUsers;

    function emailsWith(status: UserStatus): Effect.Effect<Email[], CallError> {
      return client.users
        .list({ query: { ...firstPage, status } })
        .pipe(Effect.map(({ items }) => items.map(({ email }) => email)));
    }

    assert.deepStrictEqual(yield* emailsWith("suspended"), [linus.email]);
    assert.deepStrictEqual(yield* emailsWith("active"), emailsOf(ada, barbara, grace));
  }).pipe(Effect.provide(UsersApi)),
);

it.effect("sorts by name, last name first, and by country, those with no Profile last", () =>
  Effect.gen(function* sortsNameLastName() {
    const { client, grace, ada, edsger, linus, barbara } = yield* fiveUsers;

    function emailsBy(orderBy: UserOrder, dir: "asc" | "desc"): Effect.Effect<Email[], CallError> {
      return client.users
        .list({ query: { ...firstPage, dir, orderBy } })
        .pipe(Effect.map(({ items }) => items.map(({ email }) => email)));
    }

    assert.deepStrictEqual(
      yield* emailsBy("name", "asc"),
      emailsOf(grace, barbara, ada, linus, edsger),
    );
    assert.deepStrictEqual(
      yield* emailsBy("name", "desc"),
      emailsOf(linus, ada, barbara, grace, edsger),
    );
    assert.deepStrictEqual(
      yield* emailsBy("country", "desc"),
      emailsOf(barbara, grace, ada, linus, edsger),
    );
  }).pipe(Effect.provide(UsersApi)),
);

it.effect("keeps the Users of the team asked, along with the status", () =>
  Effect.gen(function* keepsUsersTeamAsked() {
    const { client, grace, linus } = yield* fiveUsers;

    function emailsWhere(filters: {
      readonly status?: UserStatus;
      readonly team: Team;
    }): Effect.Effect<Email[], CallError> {
      return client.users
        .list({ query: { ...firstPage, ...filters } })
        .pipe(Effect.map(({ items }) => items.map(({ email }) => email)));
    }

    assert.deepStrictEqual(yield* emailsWhere({ team: "engineering" }), emailsOf(grace, linus));
    assert.deepStrictEqual(yield* emailsWhere({ status: "active", team: "engineering" }), [
      grace.email,
    ]);
  }).pipe(Effect.provide(UsersApi)),
);

it.effect("keeps the Users onboarded, or those not yet", () =>
  Effect.gen(function* keepsUsersOnboardedOr() {
    const { client, grace, ada, edsger, linus, barbara } = yield* fiveUsers;

    function emailsWhere(onboarded: boolean): Effect.Effect<Email[], CallError> {
      return client.users
        .list({ query: { ...firstPage, onboarded } })
        .pipe(Effect.map(({ items }) => items.map(({ email }) => email)));
    }

    assert.deepStrictEqual(yield* emailsWhere(true), emailsOf(ada, grace));
    assert.deepStrictEqual(yield* emailsWhere(false), emailsOf(barbara, edsger, linus));
  }).pipe(Effect.provide(UsersApi)),
);
