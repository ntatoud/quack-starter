import { Config, Effect, Option, pipe } from "effect";

/** The variables `names` lists, as the process has them, read through the ConfigProvider rather than `process.env`. */
export const environment = Effect.fn("environment")(function* read(names: readonly string[]) {
  const entries = yield* pipe(
    names,
    Effect.forEach((name) =>
      Config.String(name).pipe(
        Config.option,
        Effect.map((value) => [name, Option.getOrUndefined(value)] as const),
      ),
    ),
  );

  const variables: Readonly<Record<string, string | undefined>> = Object.fromEntries(entries);

  return variables;
});
