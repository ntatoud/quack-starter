import { Api } from "@quack/contracts/api";
import { Authentication } from "@quack/contracts/identity/authentication";
import type { Forbidden, Unauthenticated } from "@quack/contracts/identity/identity-errors";
import { CountryCode, Profile } from "@quack/contracts/identity/profile";
import type { Team } from "@quack/contracts/identity/profile";
import { Email } from "@quack/contracts/identity/user";
import type { Role, UserStatus, User } from "@quack/contracts/identity/user";
import type { Schema } from "effect";
import { DateTime, Effect } from "effect";
import type { HttpClientError } from "effect/http";
import { HttpApiMiddleware, HttpApiTest } from "effect/http-api";
import { TestClock } from "effect/testing";
import { aUser, signedIn, testApi } from "#/modules/testing/index.ts";

const UsersApi = testApi();

type CallError = HttpClientError.HttpClientError | Schema.SchemaError | Unauthenticated | Forbidden;

/** The day of the month in January 2026, at midnight UTC. */
function day(dayOfMonth: number): DateTime.Utc {
  return DateTime.makeUnsafe(`2026-01-${String(dayOfMonth).padStart(2, "0")}T00:00:00Z`);
}

function dayOrNull(dayOfMonth: number | null): DateTime.Utc | null {
  if (dayOfMonth === null) return null;

  return day(dayOfMonth);
}

interface ProfileFields {
  readonly lastName: string;
  readonly team: Team;
  readonly country: string;
}

function profileOf(name: string, profile: ProfileFields | null): Profile | null {
  if (profile === null) return null;

  return Profile.make({
    avatarUrl: null,
    country: CountryCode.make(profile.country),
    firstName: name[0]?.toUpperCase() + name.slice(1),
    jobTitle: "",
    lastName: profile.lastName,
    team: profile.team,
  });
}

function userOf(
  name: string,
  {
    role = "user",
    status = "active",
    createdOn,
    lastSignInOn,
    onboardedOn = null,
    profile,
  }: {
    readonly role?: Role;
    readonly status?: UserStatus;
    readonly createdOn: number;
    readonly lastSignInOn: number | null;
    readonly onboardedOn?: number | null;
    readonly profile: ProfileFields | null;
  },
): Omit<User, "id" | "timeZone"> {
  return {
    createdAt: day(createdOn),
    email: Email.make(`${name}@example.com`),
    lastSignInAt: dayOrNull(lastSignInOn),
    onboardedAt: dayOrNull(onboardedOn),
    profile: profileOf(name, profile),
    role,
    status,
  };
}

// Grace signs in after every date of the others: her last sign-in stays the latest.
const signInDay = day(20);

/** Five Users of every Status, and a client of Grace, their Admin, who signs in on `signInDay`. */
const fiveUsers = Effect.gen(function* fiveUsers() {
  yield* TestClock.setTime(DateTime.toEpochMillis(signInDay));

  const grace = yield* aUser(
    userOf("grace", {
      createdOn: 1,
      lastSignInOn: 10,
      onboardedOn: 1,
      profile: { country: "US", lastName: "Hopper", team: "engineering" },
      role: "admin",
    }),
  );

  const ada = yield* aUser(
    userOf("ada", {
      createdOn: 2,
      lastSignInOn: 9,
      onboardedOn: 3,
      profile: { country: "GB", lastName: "Lovelace", team: "product" },
    }),
  );

  const linus = yield* aUser(
    userOf("linus", {
      createdOn: 3,
      lastSignInOn: 5,
      profile: { country: "FI", lastName: "Torvalds", team: "engineering" },
      status: "suspended",
    }),
  );

  const edsger = yield* aUser(
    userOf("edsger", { createdOn: 5, lastSignInOn: null, profile: null, status: "invited" }),
  );

  const barbara = yield* aUser(
    userOf("barbara", {
      createdOn: 4,
      lastSignInOn: 8,
      profile: { country: "US", lastName: "Liskov", team: "design" },
    }),
  );

  const client = yield* signedIn(grace, ["users"]);

  return { ada, barbara, client, edsger, grace, linus };
});

const firstPage = { dir: "asc", orderBy: "email", page: 1, pageSize: 20 } as const;

const aSignedInUser = Effect.flatMap(aUser(), (user) =>
  Effect.map(signedIn(user, ["users", "sessions"]), (client) => ({ client, user })),
);

const visitor = HttpApiTest.groups(Api, ["users"]).pipe(
  Effect.provide(
    HttpApiMiddleware.layerClient(Authentication, ({ next, request }) => next(request)),
  ),
);

export { UsersApi, fiveUsers, firstPage, aSignedInUser, visitor };

export type { CallError };
