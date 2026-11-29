import { QueryClient, QueryObserver } from "@tanstack/react-query";
import type { QueryObserverResult } from "@tanstack/react-query";
import { Option } from "effect";
import { describe, expect, it, vi } from "vite-plus/test";

import { matchQuery, UiState } from "#/ui-state.ts";

vi.setConfig({ testTimeout: 5000 });

type Loaded = Exclude<UiState<string, Readonly<Error>>, { readonly _tag: "Idle" }>;

const offline = new Error("offline");

function describeState(state: UiState<string, Readonly<Error>>): string {
  return UiState.match(state, {
    Error: ({ error }) => `failed: ${error.message}`,
    Idle: () => "idle",
    Pending: () => "loading",
    Success: ({ data, refreshError }) =>
      Option.match(refreshError, {
        onNone: () => `loaded ${data}`,
        onSome: (error) => `loaded ${data}, refresh failed: ${error.message}`,
      }),
  });
}

const queryKey = ["value"];

async function failingQuery(): Promise<string> {
  return await Promise.reject(offline);
}

/** The result of a real observer, since the library gives no other way to build every state of it. */
function observed(client: QueryClient): QueryObserverResult<string> {
  return new QueryObserver<string>(client, {
    enabled: false,
    queryFn: failingQuery,
    queryKey,
    retry: false,
  }).getCurrentResult();
}

async function failToFetch(client: QueryClient): Promise<void> {
  await client.query({ queryFn: failingQuery, queryKey, retry: false }).catch(() => null);
}

function pendingResult(): QueryObserverResult<string> {
  return observed(new QueryClient());
}

function loadedResult(data: string): QueryObserverResult<string> {
  const client = new QueryClient();
  client.setQueryData(queryKey, data);

  return observed(client);
}

async function loadingErrorResult(): Promise<QueryObserverResult<string>> {
  const client = new QueryClient();
  await failToFetch(client);

  return observed(client);
}

async function refetchErrorResult(data: string): Promise<QueryObserverResult<string>> {
  const client = new QueryClient();
  client.setQueryData(queryKey, data);
  await failToFetch(client);

  return observed(client);
}

function describeQuery(query: QueryObserverResult<string>): string {
  return matchQuery(query, {
    Error: ({ error }) => `failed: ${error.message}`,
    Pending: () => "loading",
    Success: ({ data, refreshError }) =>
      Option.match(refreshError, {
        onNone: () => `loaded ${data}`,
        onSome: (error) => `loaded ${data}, refresh failed: ${error.message}`,
      }),
  });
}

describe("the UiState.match", () => {
  it("runs the case of the current state", () => {
    expect.hasAssertions();

    expect(describeState(UiState.idle())).toBe("idle");
    expect(describeState(UiState.pending())).toBe("loading");
    expect(describeState(UiState.error(offline))).toBe("failed: offline");
    expect(describeState(UiState.success("todos"))).toBe("loaded todos");
    const refreshFailed = UiState.success("todos", Option.some(offline));

    expect(describeState(refreshFailed)).toBe("loaded todos, refresh failed: offline");
  });

  it("takes one case per state the type can hold, no more, no less", () => {
    expect.hasAssertions();

    function describeLoaded(state: Loaded): string {
      return UiState.match(state, {
        Error: () => "failed",
        // @ts-expect-error: this state is never Idle.
        Idle: () => "idle",
        Pending: () => "loading",
        Success: () => "loaded",
      });
    }

    function describeWithoutIdle(state: UiState<string, Readonly<Error>>): string {
      // @ts-expect-error: the Idle case is missing.
      return UiState.match(state, {
        Error: () => "failed",
        Pending: () => "loading",
        Success: () => "loaded",
      });
    }

    expect(describeLoaded(UiState.pending())).toBe("loading");
    expect(describeWithoutIdle(UiState.pending())).toBe("loading");
  });
});

describe("matchQuery()", () => {
  it("is pending while the first load runs", () => {
    expect.hasAssertions();

    expect(describeQuery(pendingResult())).toBe("loading");
  });

  it("fails when the first load fails", async () => {
    expect.hasAssertions();

    expect(describeQuery(await loadingErrorResult())).toBe("failed: offline");
  });

  it("succeeds with the data", () => {
    expect.hasAssertions();

    expect(describeQuery(loadedResult("todos"))).toBe("loaded todos");
  });

  it("keeps the data when a refetch fails", async () => {
    expect.hasAssertions();

    expect(describeQuery(await refetchErrorResult("todos"))).toBe(
      "loaded todos, refresh failed: offline",
    );
  });

  it("requires a case for every state, and none for Idle", () => {
    expect.hasAssertions();

    // @ts-expect-error: the Error case is missing.
    const withoutError = matchQuery(loadedResult("todos"), {
      Pending: () => "loading",
      Success: () => "loaded",
    });

    const withIdle = matchQuery(loadedResult("todos"), {
      Error: () => "failed",
      // @ts-expect-error: a query is never Idle.
      Idle: () => "idle",
      Pending: () => "loading",
      Success: () => "loaded",
    });

    expect([withoutError, withIdle]).toStrictEqual(["loaded", "loaded"]);
  });
});
