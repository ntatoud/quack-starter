import { Effect, Schema } from "effect";

const DroppedWhenNotString = Schema.String.pipe(Schema.catchDecoding(() => Effect.succeedNone));

// A `redirect` that is not a string is dropped, not refused with an error page: anyone can write the link.
export const SignInSearch = Schema.Struct({
  redirect: Schema.optional(DroppedWhenNotString),
});
