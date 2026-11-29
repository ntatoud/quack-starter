import { describe, expect, it, vi } from "vite-plus/test";
import type { MachineContext } from "xstate";
import { createFSM } from "xstate/fsm";
import { adjacencyMapToArray, getAdjacencyMap } from "xstate/graph";

import { coveringWalks, takesEvent } from "#/modules/testing/index.ts";

vi.setConfig({ testTimeout: 5000 });

type Event = { readonly type: "open" } | { readonly type: "close" } | { readonly type: "lock" };

const door = createFSM<Readonly<MachineContext>, Event>({
  initial: "closed",
  states: {
    closed: { on: { lock: { target: "locked" }, open: { target: "opened" } } },
    locked: {},
    opened: { on: { close: { target: "closed" } } },
  },
});

function keyOf(snapshot: Readonly<typeof door.initialState>): string {
  return snapshot.value;
}

const adjacency = getAdjacencyMap(door, {
  events: [{ type: "open" }, { type: "close" }, { type: "lock" }],
  filterEvents: (snapshot, event) => takesEvent(door, snapshot, event),
  serializeState: keyOf,
});

describe("coveringWalks()", () => {
  const walks = coveringWalks(adjacency, door.initialState, keyOf);

  it("takes every transition, each walk from the initial state", () => {
    expect.hasAssertions();

    const taken = new Set<string>();

    for (const walk of walks) {
      let at = "closed";

      for (const { event, state } of walk) {
        expect(door.transition({ ...door.initialState, value: at }, event)[0]).toStrictEqual(state);
        taken.add(`${at} ${event.type}`);
        at = state.value;
      }
    }

    expect([...taken].toSorted()).toStrictEqual(
      adjacencyMapToArray(adjacency)
        .map(({ state, event }) => `${state.value} ${event.type}`)
        .toSorted(),
    );
  });

  it("starts a walk again only when no transition left is within reach", () => {
    expect.hasAssertions();

    expect(walks.map((walk) => walk.map(({ event }) => event.type))).toStrictEqual([
      ["open", "close", "lock"],
    ]);
  });
});

describe("takesEvent()", () => {
  it("leaves out the events a state does not take, which the FSM would answer with itself", () => {
    expect.hasAssertions();

    expect(
      adjacencyMapToArray(adjacency).map(({ state, event }) => `${state.value} ${event.type}`),
    ).toStrictEqual(["closed open", "closed lock", "opened close"]);
  });
});
