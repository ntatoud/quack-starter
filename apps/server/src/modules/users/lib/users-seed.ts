import { base, en, Faker } from "@faker-js/faker";
import type { Api } from "@quack/contracts/api";
import { devPassword } from "@quack/contracts/identity/dev-accounts";
import { CountryCode, Profile, Team } from "@quack/contracts/identity/profile";
import { Email, User, UserId } from "@quack/contracts/identity/user";
import type { Role, TimeZone, UserStatus } from "@quack/contracts/identity/user";
import { DateTime, Effect, Redacted } from "effect";
import type { HttpApiClient } from "effect/http-api";

import { seedDate } from "#/database/seed-date.ts";
import { hashPassword } from "#/modules/users/lib/password.ts";
import { userQueries } from "#/modules/users/lib/user-queries.ts";
import { Users } from "#/modules/users/lib/users.ts";

function zoneNamed(name: string): TimeZone {
  return DateTime.zoneMakeNamedUnsafe(name);
}

const paris = zoneNamed("Europe/Paris");

// Taken in turn, not drawn: a draw of faker would change every User after it.
const timeZones = [
  paris,
  ...[
    "Europe/London",
    "America/New_York",
    "America/Los_Angeles",
    "Asia/Tokyo",
    "Australia/Sydney",
  ].map((zone) => zoneNamed(zone)),
];

interface Identity {
  readonly email: string;
  readonly firstName: string;
  readonly lastName: string;
}

function randomUsers(faker: Faker, count: number): readonly User[] {
  const emails = new Set<string>();
  const users: User[] = [];

  function drawIdentity(): Identity {
    const firstName = faker.person.firstName();
    const lastName = faker.person.lastName();
    const email = faker.internet.email({ firstName, lastName }).toLowerCase();

    return { email, firstName, lastName };
  }

  while (users.length < count) {
    let identity = drawIdentity();

    while (emails.has(identity.email)) identity = drawIdentity();
    const { email, firstName, lastName } = identity;

    emails.add(email);

    const status = faker.helpers.weightedArrayElement<UserStatus>([
      { value: "active", weight: 80 },
      { value: "invited", weight: 12 },
      { value: "suspended", weight: 8 },
    ]);

    const createdAt = faker.date.past({ refDate: DateTime.toDateUtc(seedDate), years: 2 });
    const createdAtTime = DateTime.fromDateUnsafe(createdAt);
    const id = UserId.make(faker.string.uuid());

    const lastSignInAt =
      status === "invited"
        ? null
        : DateTime.fromDateUnsafe(
            faker.date.between({ from: createdAt, to: DateTime.toDateUtc(seedDate) }),
          );

    const profile = faker.datatype.boolean({ probability: 0.1 })
      ? null
      : Profile.make({
          avatarUrl: faker.datatype.boolean({ probability: 0.6 })
            ? faker.image.personPortrait({ size: 128 })
            : null,
          country: CountryCode.make(faker.location.countryCode("alpha-2")),
          firstName,
          jobTitle: faker.person.jobTitle(),
          lastName,
          team: faker.helpers.arrayElement(Team.literals),
        });

    users.push(
      User.make({
        createdAt: createdAtTime,
        email: Email.make(email),
        id,
        lastSignInAt,
        // Onboarded minutes after signing up, by a constant: a draw of faker would change every User after it.
        onboardedAt:
          profile === null || lastSignInAt === null
            ? null
            : DateTime.add(createdAtTime, { minutes: 5 }),
        profile,
        role: "user",
        status,
        // `?? paris` only satisfies the index check: the list is never empty.
        timeZone: timeZones[users.length % timeZones.length] ?? paris,
      }),
    );
  }

  return users;
}

function seededFaker() {
  const faker = new Faker({ locale: [en, base] });
  faker.seed(1);

  return faker;
}

const devProfileOf: Readonly<
  Record<Role, { readonly firstName: string; readonly jobTitle: string }>
> = {
  admin: { firstName: "Admin", jobTitle: "Administrator" },
  user: { firstName: "User", jobTitle: "Member" },
};

/**
 * Users of every Status, some with no Profile or never signed in, the same at every run: no endpoint makes a User
 * `invited`, nor one who signed up before today.
 */
export const seedUsers = Effect.gen(function* seedUsers() {
  const { create } = yield* userQueries;
  const faker = seededFaker();
  const seeded = randomUsers(faker, 100);

  // One hash for them all: argon2 takes tens of milliseconds by design.
  const passwordHash = yield* hashPassword(Redacted.make(devPassword));

  yield* Effect.forEach(seeded, (user) => Effect.orDie(create(user, passwordHash)), {
    discard: true,
  });
  yield* Effect.logInfo(`Seeded ${seeded.length} Users`).pipe(
    Effect.annotateLogs({
      first: seeded.slice(0, 3).map(({ email }) => email),
      password: devPassword,
    }),
  );
});

/**
 * Onboards a dev account, signed up through the Api, and fills in its Profile as its User would. An Admin is no Role
 * an endpoint gives: `Users` gives it, as nothing else can make the first one.
 */
export const seedDevAccount = Effect.fn("seedDevAccount")(function* seedDevAccount(
  users: HttpApiClient.ForApi<typeof Api>["users"],
  id: UserId,
  role: Role,
) {
  const { firstName, jobTitle } = devProfileOf[role];
  const name = { firstName, lastName: "Quack" };
  yield* users.completeOnboarding({ payload: name });
  yield* users.updateProfile({
    payload: Profile.make({
      ...name,
      avatarUrl: null,
      country: CountryCode.make("FR"),
      jobTitle,
      team: "operations",
    }),
  });

  if (role === "admin") yield* (yield* Users).grantRole(id, role);
});
