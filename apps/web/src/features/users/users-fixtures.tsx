import { User } from "@quack/contracts/identity/user";
import type { Role, UserId } from "@quack/contracts/identity/user";
import { defaultPageSize } from "@quack/contracts/pagination/paginated";
import { Effect, Schema } from "effect";
import { page } from "vite-plus/test/browser";
import type { Locator } from "vite-plus/test/browser";
import type { ReadonlyRequest } from "#/lib/readonly-request.ts";
import { createOverrides } from "#/testing/overrides.ts";
import type { Overrides } from "#/testing/overrides.ts";
import { renderApp, testUser } from "#/testing/render-app.tsx";
import type { ApiHandler, RenderAppOptions, RenderedApp } from "#/testing/render-app.tsx";

type EncodedUser = typeof User.Encoded;

const admin = testUser({ email: "admin@quack.dev", id: "user-admin", role: "admin" });

function user(ordinal: number, role: Role = "user"): EncodedUser {
  return testUser({
    email: `user-${ordinal}@quack.dev`,
    id: `user-${ordinal}`,
    onboardedAt: null,
    role,
  });
}

const ada = testUser({
  email: "ada@quack.dev",
  id: "user-ada",
  onboardedAt: "2026-01-02T00:00:00.000Z",
  profile: {
    avatarUrl: null,
    country: "GB",
    firstName: "Ada",
    jobTitle: "Analyst",
    lastName: "Lovelace",
    team: "engineering",
  },
  role: "admin",
  status: "suspended",
});

type Endpoint = "list" | "get" | "update" | "remove";

function endpointOf(request: ReadonlyRequest): Endpoint {
  if (request.method === "PATCH") return "update";

  if (request.method === "DELETE") return "remove";

  if (new URL(request.url).pathname === "/api/users") return "list";

  return "get";
}

function idOf(request: ReadonlyRequest): string {
  return new URL(request.url).pathname.split("/").at(-1) ?? "";
}

function notFound(id: typeof UserId.Encoded): Response {
  return Response.json({ _tag: "UserNotFound", id }, { status: 404 });
}

const Changes = Schema.Struct({
  role: Schema.optionalKey(User.fields.role),
  status: Schema.optionalKey(User.fields.status),
});

const decodeChanges = Schema.decodeEffect(Schema.fromJsonString(Changes));

interface SentRequest {
  readonly endpoint: Endpoint;
  readonly url: Readonly<URL>;
  readonly body: unknown;
}

interface UsersApi extends Overrides<Endpoint> {
  readonly answer: Readonly<Record<Endpoint, ApiHandler>>;
  readonly handler: ApiHandler;
  /** Holds every request to `endpoint` until the returned function lets them through, answered as usual. */
  readonly hold: (endpoint: Endpoint) => () => void;
  readonly sent: (endpoint: Endpoint) => readonly SentRequest[];
}

/**
 * The Users of the API, kept in memory: the list pages them in their order, and ignores its search, filters and
 * order. A test replaces how one endpoint answers with `override`, at any time, and reaches the usual answer through
 * `answer`.
 */
function usersApi(...initial: readonly EncodedUser[]): UsersApi {
  let users = [...initial];
  const requests: SentRequest[] = [];
  const overrides = createOverrides<Endpoint>();

  const answer: Record<Endpoint, ApiHandler> = {
    get: (request) => {
      const found = users.find((one) => one.id === idOf(request));

      if (found === undefined) return notFound(idOf(request));

      return Response.json(found);
    },
    list: (request) => {
      const { searchParams } = new URL(request.url);
      const size = Number(searchParams.get("pageSize"));
      const start = (Number(searchParams.get("page")) - 1) * size;

      return Response.json({ items: users.slice(start, start + size), total: users.length });
    },
    remove: (request) => {
      const id = idOf(request);

      if (!users.some((one) => one.id === id)) return notFound(id);

      users = users.filter((one) => one.id !== id);

      return new Response(null, { status: 204 });
    },
    update: async (request) => {
      const id = idOf(request);
      const body = await request.text();
      const changes = await Effect.runPromise(decodeChanges(body));
      users = users.map((one) => {
        if (one.id !== id) return one;

        return { ...one, ...changes };
      });
      const found = users.find((one) => one.id === id);

      if (found === undefined) return notFound(id);

      return Response.json(found);
    },
  };

  async function handler(request: ReadonlyRequest): Promise<Response> {
    const endpoint = endpointOf(request);
    const body: unknown = endpoint === "update" ? await request.clone().json() : undefined;
    requests.push({ body, endpoint, url: new URL(request.url) });

    return await (overrides.answerOf(endpoint) ?? answer[endpoint])(request);
  }

  function hold(endpoint: Endpoint): () => void {
    const release: PromiseWithResolvers<void> = Promise.withResolvers();
    overrides.override(endpoint, async (request) => {
      await release.promise;

      return await answer[endpoint](request);
    });

    return () => {
      release.resolve();
    };
  }

  function sent(endpoint: Endpoint): readonly SentRequest[] {
    return requests.filter((request) => request.endpoint === endpoint);
  }

  return { ...overrides, answer, handler, hold, sent };
}

async function open(
  url: string,
  api: UsersApi,
  options: Omit<RenderAppOptions, "api"> = {},
): Promise<RenderedApp> {
  return await renderApp(url, { api: api.handler, currentUser: admin, ...options });
}

const total = defaultPageSize + 1;

/** Two pages of Users, an Admin first. */
function twoPages(): UsersApi {
  return usersApi(
    user(1, "admin"),
    ...Array.from({ length: total - 1 }, (_item, index) => user(index + 2)),
  );
}

function none(): UsersApi {
  const api = usersApi();
  api.override("list", () => Response.json({ items: [], total: 0 }));

  return api;
}

function pagination(): Locator {
  return page.getByRole("navigation", { name: "Pages of users" });
}

function nextPage(): Locator {
  return pagination().getByRole("link", { name: "Next" });
}

function sortOf(column: string): string | null | undefined {
  return page
    .getByRole("button", { exact: true, name: column })
    .element()
    .closest("th")
    ?.getAttribute("aria-sort");
}

function queryOf(api: UsersApi, call = 0): URLSearchParams | undefined {
  return api.sent("list")[call]?.url.searchParams;
}

function lastQuery(api: UsersApi): URLSearchParams | undefined {
  return api.sent("list").at(-1)?.url.searchParams;
}

export {
  admin,
  user,
  ada,
  idOf,
  notFound,
  usersApi,
  open,
  total,
  twoPages,
  none,
  pagination,
  nextPage,
  sortOf,
  queryOf,
  lastQuery,
};

export type { UsersApi, EncodedUser, Endpoint, SentRequest };
