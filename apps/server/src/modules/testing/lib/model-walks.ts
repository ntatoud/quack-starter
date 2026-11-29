import { Effect, Option } from "effect";
import type { AdjacencyMap, AdjacencyValue } from "xstate/graph";

export interface ModelStep<TSnapshot, TEvent> {
  readonly event: TEvent;
  /** What the model expects once the event is handled. */
  readonly state: TSnapshot;
}

/**
 * Whether the table of an FSM has a transition for `event` in the state of `snapshot`. The FSM answers any other event
 * with the same snapshot, which `xstate/graph` takes for a transition back to the state: pass this to `filterEvents`.
 */
export function takesEvent(
  fsm: { readonly config: { readonly states: Readonly<Record<string, { readonly on?: object }>> } },
  snapshot: { readonly value: string },
  event: { readonly type: string },
): boolean {
  return Object.hasOwn(fsm.config.states[snapshot.value]?.on ?? {}, event.type);
}

/**
 * Walks from the initial state of a model that together take each of its transitions once at least. A walk goes on to
 * the nearest transition not taken yet, and a new walk starts from the initial state when none is left within reach:
 * fewer walks than one per transition, each of them a fresh start of the system the model stands for.
 *
 * `keyOf` must be the `serializeState` the adjacency map was built with.
 */
export function coveringWalks<TSnapshot, TEvent>(
  adjacency: AdjacencyMap<TSnapshot, TEvent>,
  initial: TSnapshot,
  keyOf: (snapshot: TSnapshot) => string,
): readonly (readonly ModelStep<TSnapshot, TEvent>[])[] {
  const nodes = new Map<string, AdjacencyValue<TSnapshot, TEvent>>(Object.entries(adjacency));

  function transitionsOf(key: string): (readonly [string, ModelStep<TSnapshot, TEvent>])[] {
    return Object.entries(nodes.get(key)?.transitions ?? {});
  }

  const untaken = new Set(
    Object.keys(adjacency).flatMap((key) =>
      transitionsOf(key).map(([eventKey]) => `${key} ${eventKey}`),
    ),
  );

  /** The steps from `from` to, and through, the nearest transition not taken yet. */
  function routeToUntaken(from: string): Option.Option<ModelStep<TSnapshot, TEvent>[]> {
    const routes = new Map<string, readonly ModelStep<TSnapshot, TEvent>[]>([[from, []]]);
    const queue = [from];

    for (let key = queue.shift(); key !== undefined; key = queue.shift()) {
      const route = routes.get(key) ?? [];

      for (const [eventKey, { event, state }] of transitionsOf(key)) {
        if (untaken.has(`${key} ${eventKey}`)) return Option.some([...route, { event, state }]);
      }

      for (const [, { event, state }] of transitionsOf(key)) {
        const next = keyOf(state);

        if (!routes.has(next)) {
          routes.set(next, [...route, { event, state }]);
          queue.push(next);
        }
      }
    }

    return Option.none();
  }

  const walks: (readonly ModelStep<TSnapshot, TEvent>[])[] = [];

  while (untaken.size > 0) {
    const walk: ModelStep<TSnapshot, TEvent>[] = [];
    let at = keyOf(initial);

    for (let route = routeToUntaken(at); Option.isSome(route); route = routeToUntaken(at)) {
      for (const step of route.value) {
        const eventKey = transitionsOf(at).find(
          ([, transition]) => transition.event === step.event,
        )?.[0];

        untaken.delete(`${at} ${eventKey}`);
        at = keyOf(step.state);
      }

      walk.push(...route.value);
    }

    // The map was built from the initial state, so each of its transitions is within reach and this stops only a
    // loop that would never end; a transition left untaken shows in the walks a model's own test asserts on.
    if (walk.length === 0) break;
    walks.push(walk);
  }

  return walks;
}

/** "ok" when the request succeeds, "refused" when it fails as a wrong password or a dead link does, the tag otherwise. */
export function answerOf<Success, Failure extends { readonly _tag: string }, Requirements>(
  request: Effect.Effect<Success, Failure, Requirements>,
): Effect.Effect<string, never, Requirements> {
  return request.pipe(
    Effect.match({
      onFailure: (failure) => {
        if (failure._tag === "InvalidCredentials" || failure._tag === "ExpiredLink")
          return "refused";

        return failure._tag;
      },
      onSuccess: () => "ok",
    }),
  );
}
