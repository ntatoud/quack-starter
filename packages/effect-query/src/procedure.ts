import type {
  DataTag,
  QueryFunction,
  UseMutationOptions,
  UseQueryOptions,
} from "@tanstack/react-query";
import { Cause, Exit, Option } from "effect";
import type { Effect } from "effect";

/** Rejects with the typed failure, so TanStack Query exposes it as `error`. */
function unwrap<Success, Failure>(exit: Exit.Exit<Success, Failure>): Success {
  if (Exit.isSuccess(exit)) return exit.value;
  const error = Cause.findErrorOption(exit.cause);
  throw Option.getOrElse(error, () => Cause.squash(exit.cause));
}

function makeKey(path: readonly string[], { type, input }: ProcedureKeyOptions = {}): ProcedureKey {
  if (type === undefined && input === undefined) return [path];

  return [path, { ...(type && { type }), ...(input !== undefined && { input }) }];
}

export type QueryOptionsOf<Success, Failure> = QueryOverrides<Success, Failure> & {
  readonly queryKey: QueryKeyOf<Success, Failure>;
  readonly queryFn: QueryFunction<Success, QueryKeyOf<Success, Failure>>;
};

export type OperationType = "query" | "mutation";

/** TanStack Query matches keys partially: a shorter path, or no `type` or `input`, matches every entry below it. */
export type ProcedureKey = readonly [path: readonly string[], options?: ProcedureKeyOptions];

/** The shape of `ManagedRuntime.runPromiseExit`. */
export type Run<Requirements, ER> = <Success, Failure>(
  effect: Effect.Effect<Success, Failure, Requirements>,
  options?: { readonly signal?: AbortSignal },
) => Promise<Exit.Exit<Success, Failure | ER>>;

export type QueryKeyOf<Success, Failure> = DataTag<ProcedureKey, Success, Failure>;

export type QueryOverrides<Success, Failure> = Omit<
  UseQueryOptions<Success, Failure, Success, QueryKeyOf<Success, Failure>>,
  "queryKey" | "queryFn"
>;

export type QueryArgs<Input, Success, Failure> = QueryOverrides<Success, Failure> &
  (undefined extends Input ? { readonly input?: Input } : { readonly input: Input });

export interface Procedure<Input, Success, Failure> {
  readonly key: (options?: {
    readonly type?: OperationType;
    readonly input?: Input;
  }) => ProcedureKey;

  readonly queryOptions: (
    ...args: undefined extends Input
      ? [options?: QueryArgs<Input, Success, Failure>]
      : [options: QueryArgs<Input, Success, Failure>]
  ) => QueryOptionsOf<Success, Failure>;

  readonly mutationOptions: <TOnMutateResult = unknown>(
    overrides?: Omit<
      UseMutationOptions<Success, Failure, Input, TOnMutateResult>,
      "mutationKey" | "mutationFn"
    >,
  ) => UseMutationOptions<Success, Failure, Input, TOnMutateResult>;
}

export function makeProcedure<Input, Success, Failure, Requirements, ER>(
  path: readonly string[],
  effect: (input: Input) => Effect.Effect<Success, Failure, Requirements>,
  run: Run<Requirements, ER>,
): Procedure<Input, Success, Failure | ER> {
  // Written against the widest argument: the conditional tuple of `Procedure` does not resolve
  // while `Input` is generic.
  function queryOptions(
    options?: QueryOverrides<Success, Failure | ER> & { readonly input?: Input },
  ): QueryOptionsOf<Success, Failure | ER> {
    const { input, ...overrides } = options ?? {};

    return {
      ...overrides,
      // A cancelled query interrupts the Effect, which aborts the request.
      queryFn: async ({ signal }: { readonly signal: AbortSignal }) =>
        await run(effect(input as Input), { signal }).then(unwrap),
      queryKey: makeKey(path, { input, type: "query" }) as QueryKeyOf<Success, Failure | ER>,
    };
  }

  return {
    key: (options) => makeKey(path, options),
    mutationOptions: (overrides) => ({
      ...overrides,
      mutationFn: async (input) => await run(effect(input)).then(unwrap),
      mutationKey: makeKey(path, { type: "mutation" }),
    }),
    queryOptions,
  };
}

export interface ProcedureKeyOptions {
  readonly type?: OperationType;
  readonly input?: unknown;
}
