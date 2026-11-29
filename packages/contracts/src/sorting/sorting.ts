import { Effect, Schema } from "effect";

interface SortingFields<Field extends string> {
  readonly dir: Schema.withDecodingDefaultKey<typeof SortDirection>;
  readonly orderBy: Schema.withDecodingDefaultKey<
    Schema.Literals<readonly [Field, ...(readonly Field[])]>
  >;
}

export const SortDirection = Schema.Literals(["asc", "desc"]);

export type SortDirection = typeof SortDirection.Type;

/** The fields of a query that sorts a list: `orderBy`, one of `fields`, and `dir`, ascending by default. */
export function sortingFields<const Field extends string>(
  fields: readonly [Field, ...(readonly Field[])],
  defaultField: NoInfer<Field>,
): SortingFields<Field> {
  return {
    dir: SortDirection.pipe(Schema.withDecodingDefaultKey(Effect.succeed<SortDirection>("asc"))),
    orderBy: Schema.Literals(fields).pipe(
      Schema.withDecodingDefaultKey(Effect.succeed(defaultField)),
    ),
  };
}

export type { SortingFields };
