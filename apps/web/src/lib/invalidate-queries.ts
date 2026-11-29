import type { MutationFunctionContext, QueryKey, UseMutationOptions } from "@tanstack/react-query";

const contextIndex = 4;

export type SettledArguments = [
  data: unknown,
  error: unknown,
  input: unknown,
  onMutateResult: unknown,
  context: MutationFunctionContext,
];

export type InvalidatingOptions = Required<
  Pick<UseMutationOptions<unknown, unknown, unknown>, "onSettled">
>;

/** Settled or failed, what the mutation touched may have changed: its queries refetch. */
export function invalidating(queryKey: QueryKey): InvalidatingOptions {
  return {
    onSettled: async (...settled: SettledArguments) => {
      await settled[contextIndex].client.invalidateQueries({ queryKey });
    },
  };
}
