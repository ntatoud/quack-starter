import type { QueryObserverResult } from "@tanstack/react-query";
import { Option } from "effect";
import { describe, expect, it, vi } from "vite-plus/test";

import { matchQuery, UiState } from "#/ui-state.ts";

vi.setConfig({ testTimeout: 5000 });

type Loaded = Exclude<UiState<string, Error>, { readonly _tag: "Idle" }>;

const offline = new Error("offline");

const describeState = (state: UiState<string, Error>) =>
  UiState.match(state, {
    Error: ({ error }) => `failed: ${error.message}`,
    Idle: () => "idle",
    Pending: () => "loading",
    Success: ({ data, refreshError }) =>
      Option.match(refreshError, {
        onNone: () => `loaded ${data}`,
        onSome: (error) => `loaded ${data}, refresh failed: ${error.message}`,
      }),
  });

const result = (fields: Partial<QueryObserverResult<string>>) =>
  ({
    data: undefined,
    error: null,
    isLoadingError: false,
    isPending: false,
    isRefetchError: false,
    ...fields,
  }) as QueryObserverResult<string>;

const describeQuery = (query: QueryObserverResult<string>) =>
  matchQuery(query, {
    Error: ({ error }) => `failed: ${error.message}`,
    Pending: () => "loading",
    Success: ({ data, refreshError }) =>
      Option.match(refreshError, {
        onNone: () => `loaded ${data}`,
        onSome: (error) => `loaded ${data}, refresh failed: ${error.message}`,
      }),
  });

describe("the UiState.match", () => {
  it("runs the case of the current state", () => {
    expect.hasAssertions();

    expect(describeState(UiState.idle())).toBe("idle");
    expect(describeState(UiState.pending())).toBe("loading");
    expect(describeState(UiState.error(offline))).toBe("failed: offline");
    expect(describeState(UiState.success("todos"))).toBe("loaded todos");
    expect(describeState(UiState.success("todos", Option.some(offline)))).toBe(
      "loaded todos, refresh failed: offline",
    );
  });

  it("takes one case per state the type can hold, no more, no less", () => {
    expect.hasAssertions();

    const describeLoaded = (state: Loaded) =>
      UiState.match(state, {
        Error: () => "failed",
        // @ts-expect-error: this state is never Idle.
        Idle: () => "idle",
        Pending: () => "loading",
        Success: () => "loaded",
      });

    const describeWithoutIdle = (state: UiState<string, Error>) =>
      // @ts-expect-error: the Idle case is missing.
      UiState.match(state, {
        Error: () => "failed",
        Pending: () => "loading",
        Success: () => "loaded",
      });

    expect(describeLoaded(UiState.pending())).toBe("loading");
    expect(describeWithoutIdle(UiState.pending())).toBe("loading");
  });
});

describe("matchQuery()", () => {
  it("is pending while the first load runs", () => {
    expect.hasAssertions();

    expect(describeQuery(result({ isPending: true }))).toBe("loading");
  });

  it("fails when the first load fails", () => {
    expect.hasAssertions();

    expect(describeQuery(result({ error: offline, isLoadingError: true }))).toBe("failed: offline");
  });

  it("succeeds with the data", () => {
    expect.hasAssertions();

    expect(describeQuery(result({ data: "todos" }))).toBe("loaded todos");
  });

  it("keeps the data when a refetch fails", () => {
    expect.hasAssertions();

    expect(describeQuery(result({ data: "todos", error: offline, isRefetchError: true }))).toBe(
      "loaded todos, refresh failed: offline",
    );
  });

  it("requires a case for every state, and none for Idle", () => {
    expect.hasAssertions();

    // @ts-expect-error: the Error case is missing.
    const withoutError = matchQuery(result({ data: "todos" }), {
      Pending: () => "loading",
      Success: () => "loaded",
    });

    const withIdle = matchQuery(result({ data: "todos" }), {
      Error: () => "failed",
      // @ts-expect-error: a query is never Idle.
      Idle: () => "idle",
      Pending: () => "loading",
      Success: () => "loaded",
    });

    expect([withoutError, withIdle]).toStrictEqual(["loaded", "loaded"]);
  });
});
