import { CountryCode, JobTitle, PersonName, Team } from "@quack/contracts/identity/profile";
import type { Profile } from "@quack/contracts/identity/profile";
import { Schema, SchemaTransformation } from "effect";

const EmptyAsNull = Schema.String.pipe(
  Schema.decodeTo(
    Schema.NullOr(Schema.String),
    SchemaTransformation.transform<string | null, string>({
      decode: (text) => (text === "" ? null : text),
      encode: (text) => text ?? "",
    }),
  ),
);

/** What the Profile form holds: text only, trimmed first, since surrounding whitespace is not a mistake to report. */
const ProfileDraft = Schema.Struct({
  avatarUrl: Schema.Trim.pipe(Schema.decodeTo(EmptyAsNull)),
  country: EmptyAsNull.pipe(Schema.decodeTo(Schema.NullOr(CountryCode))),
  firstName: Schema.Trim.pipe(Schema.decodeTo(PersonName)),
  jobTitle: Schema.Trim.pipe(Schema.decodeTo(JobTitle)),
  lastName: Schema.Trim.pipe(Schema.decodeTo(PersonName)),
  team: EmptyAsNull.pipe(Schema.decodeTo(Schema.NullOr(Team))),
});

const emptyProfileDraft: typeof ProfileDraft.Encoded = {
  avatarUrl: "",
  country: "",
  firstName: "",
  jobTitle: "",
  lastName: "",
  team: "",
};

const profileDraftOf = (profile: typeof Profile.Encoded | null): typeof ProfileDraft.Encoded =>
  profile === null
    ? emptyProfileDraft
    : {
        ...profile,
        avatarUrl: profile.avatarUrl ?? "",
        country: profile.country ?? "",
        team: profile.team ?? "",
      };

export { ProfileDraft, profileDraftOf };
