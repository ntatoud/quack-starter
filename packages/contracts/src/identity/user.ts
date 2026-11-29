import { Schema, SchemaTransformation } from "effect";

import { Profile } from "#/identity/profile.ts";

export const UserId = Schema.String.pipe(Schema.brand("UserId"));

export type UserId = typeof UserId.Type;

/** Deliberately loose: only a message sent to the address proves it exists. */
export const Email = Schema.String.pipe(
  Schema.decode(SchemaTransformation.trim()),
  Schema.decode(SchemaTransformation.toLowerCase()),
)
  .check(
    Schema.isPattern(/^[^@]+@[^@]+$/u, {
      message: "Enter an email address, like name@example.com",
    }),
    Schema.isMaxLength(254, { message: "Email must be at most 254 characters" }),
  )
  .pipe(Schema.brand("Email"));

export type Email = typeof Email.Type;

/** No trim: a space is a valid character. */
export const Password = Schema.RedactedFromValue(
  Schema.String.check(
    Schema.isMinLength(12, { message: "Password must be at least 12 characters" }),
    Schema.isMaxLength(128, { message: "Password must be at most 128 characters" }),
  ),
);

export type Password = typeof Password.Type;

/** An IANA name, such as `Europe/Paris`. A fixed offset is refused: it would keep its hour when daylight saving time changes. */
export const TimeZone = Schema.TimeZoneNamedFromString.check(
  Schema.makeFilter((zone) => !/^[+-]/u.test(zone.id), {
    message: "Choose a time zone by its name",
  }),
);

export type TimeZone = typeof TimeZone.Type;

export const Role = Schema.Literals(["user", "admin"]);

export type Role = typeof Role.Type;

/** Only an `active` User signs in: an `invited` one has not chosen a password yet, a `suspended` one is refused by an Admin. */
export const UserStatus = Schema.Literals(["active", "invited", "suspended"]);

export type UserStatus = typeof UserStatus.Type;

export const User = Schema.Struct({
  createdAt: Schema.DateTimeUtcFromString,
  email: Email,
  id: UserId,
  lastSignInAt: Schema.NullOr(Schema.DateTimeUtcFromString),
  /** `null` until the User completes the onboarding. Only then do they reach the app. */
  onboardedAt: Schema.NullOr(Schema.DateTimeUtcFromString),
  /** `null` until the User fills it in: a sign-up asks for an email and a password only. */
  profile: Schema.NullOr(Profile),
  role: Role,
  status: UserStatus,
  /** Where the User lives: their Days, Today among them, are the dates of this zone. */
  timeZone: TimeZone,
});

export type User = typeof User.Type;

/** The Current User, as `GET /api/me` answers: their User, with what only they see of it. */
export const Me = Schema.Struct({
  ...User.fields,
  /** The email of an Email Change waiting for its link to be opened, `null` when there is none. */
  pendingEmail: Schema.NullOr(Email),
});

export type Me = typeof Me.Type;
