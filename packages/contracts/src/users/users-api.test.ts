import { Schema } from "effect";
import { describe, expect, it, vi } from "vite-plus/test";

import { UserListQuery } from "#/users/users-api.ts";

vi.setConfig({ testTimeout: 5000 });

const filterCases = [
  [{ role: "admin" }, { _tag: "Some", value: { role: "admin" } }],
  [{ status: "suspended" }, { _tag: "Some", value: { status: "suspended" } }],
  [{ team: "sales" }, { _tag: "Some", value: { team: "sales" } }],
  [{ onboarded: false }, { _tag: "Some", value: { onboarded: false } }],
  [{ role: "owner" }, { _tag: "None" }],
  [{ status: "deleted" }, { _tag: "None" }],
  [{ team: "Sales" }, { _tag: "None" }],
  [{ onboarded: "maybe" }, { _tag: "None" }],
] as const;

const decode = Schema.decodeUnknownOption(UserListQuery);

describe("the UserListQuery", () => {
  it("sorts by email, ascending, when the query says nothing", () => {
    expect.hasAssertions();

    expect(Schema.decodeSync(UserListQuery)({})).toStrictEqual({
      dir: "asc",
      orderBy: "email",
      page: 1,
      pageSize: 20,
    });
  });

  it("trims and lowercases the search, up to the length of an email", () => {
    expect.hasAssertions();

    expect(Schema.decodeSync(UserListQuery)({ search: "  Ada@Example " }).search).toBe(
      "ada@example",
    );
    expect(decode({ search: "a".repeat(254) })._tag).toBe("Some");
    expect(decode({ search: "a".repeat(255) })._tag).toBe("None");
  });

  it.each(filterCases)(
    "filters by a Role, a status, a team, and whether onboarded, nothing else: %j",
    (query, outcome) => {
      expect.hasAssertions();

      expect(decode(query)).toMatchObject(outcome);
    },
  );
});

it.each([
  [{ dir: "desc", orderBy: "role" }, "Some"],
  [{ orderBy: "status" }, "Some"],
  [{ orderBy: "lastSignInAt" }, "Some"],
  [{ orderBy: "onboardedAt" }, "Some"],
  [{ orderBy: "passwordHash" }, "None"],
  [{ orderBy: "name" }, "Some"],
  [{ orderBy: "country" }, "Some"],
  [{ orderBy: "jobTitle" }, "None"],
  [{ orderBy: "id" }, "None"],
  [{ orderBy: "Email" }, "None"],
  [{ dir: "up" }, "None"],
] as const)(
  "the UserListQuery orders by a field of the User or of its Profile, ascending or descending, nothing else: %j is %s",
  (query, outcome) => {
    expect.hasAssertions();

    expect(decode(query)._tag).toBe(outcome);
  },
);
