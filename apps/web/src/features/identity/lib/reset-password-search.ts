import { Effect, Schema } from "effect";

const DroppedWhenNotString = Schema.String.pipe(Schema.catchDecoding(() => Effect.succeedNone));

// A `token` that is not a string is dropped, not refused with an error page: the page then says the link is expired.
export const ResetPasswordSearch = Schema.Struct({
  token: Schema.optional(DroppedWhenNotString),
});
