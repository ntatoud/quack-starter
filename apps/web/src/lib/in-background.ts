import { Effect } from "effect";

/** Starts work nobody awaits, a navigation or a refetch: a rejection is logged rather than lost. */
export function inBackground<Value>(task: PromiseLike<Value>): void {
  Effect.runFork(Effect.promise(() => task).pipe(Effect.tapCause(Effect.logError)));
}
