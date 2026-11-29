import type { QueryObserverResult } from "@tanstack/react-query";
import { Data, Option } from "effect";

type UiState<Loaded, Failure> = Data.TaggedEnum<{
  Idle: object;
  Pending: object;
  Error: { readonly error: Failure };
  /** A refresh that fails keeps the data already loaded: it shows with the error, not instead of it. */
  Success: { readonly data: Loaded; readonly refreshError: Option.Option<Failure> };
}>;

interface UiStateDefinition extends Data.TaggedEnum.WithGenerics<2> {
  readonly taggedEnum: UiState<this["A"], this["B"]>;
}

const tagged = Data.taggedEnum<UiStateDefinition>();

const UiState = {
  error: <Failure, Loaded = never>(
    error: Failure,
  ): Data.TaggedEnum.Value<UiState<Loaded, Failure>, "Error"> => tagged.Error({ error }),
  idle: <Loaded = never, Failure = never>(): Data.TaggedEnum.Value<
    UiState<Loaded, Failure>,
    "Idle"
  > => tagged.Idle(),
  /**
   * Takes one case per state the type of `state` can hold, no more, no less: a state left
   * without a case does not compile, and neither does a case for a state that cannot happen.
   */
  match: <State extends AnyUiState, Cases extends UiStateCases<State>>(
    state: State,
    cases: Cases & NoExtraCases<State, Cases>,
  ): ReturnType<Cases[State["_tag"]]> => {
    const handle = cases[state._tag as State["_tag"]] as (
      state: State,
    ) => ReturnType<Cases[State["_tag"]]>;

    return handle(state);
  },
  pending: <Loaded = never, Failure = never>(): Data.TaggedEnum.Value<
    UiState<Loaded, Failure>,
    "Pending"
  > => tagged.Pending(),
  success: <Loaded, Failure = never>(
    data: Loaded,
    refreshError: Option.Option<Failure> = Option.none(),
  ): Data.TaggedEnum.Value<UiState<Loaded, Failure>, "Success"> =>
    tagged.Success({ data, refreshError }),
};

function fromQuery<Loaded, Failure>(
  result: QueryObserverResult<Loaded, Failure>,
): QueryUiState<Loaded, Failure> {
  if (result.isPending) return UiState.pending();

  if (result.isLoadingError) return UiState.error(result.error);

  if (result.isRefetchError) return UiState.success(result.data, Option.some(result.error));

  return UiState.success(result.data);
}

export type AnyUiState = UiState<unknown, unknown>;

export type UiStateCases<State extends AnyUiState, Result = unknown> = {
  readonly [Tag in State["_tag"]]: (state: Data.TaggedEnum.Value<State, Tag>) => Result;
};

export type NoExtraCases<State extends AnyUiState, Cases> = {
  readonly [Tag in Exclude<keyof Cases, State["_tag"]>]: never;
};

/** A query starts loading as soon as it exists, so it is never Idle. */
export type QueryUiState<Loaded, Failure> = Exclude<
  UiState<Loaded, Failure>,
  { readonly _tag: "Idle" }
>;

export function matchQuery<
  Loaded,
  Failure,
  Cases extends UiStateCases<QueryUiState<Loaded, Failure>>,
>(
  result: QueryObserverResult<Loaded, Failure>,
  cases: Cases & NoExtraCases<QueryUiState<Loaded, Failure>, Cases>,
): ReturnType<Cases[QueryUiState<Loaded, Failure>["_tag"]]> {
  return UiState.match(fromQuery(result), cases);
}

export { UiState };
