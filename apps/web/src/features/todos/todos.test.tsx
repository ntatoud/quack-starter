import type { Todo, TodoId } from "@quack/contracts/todos/todo";
import { Effect, Schema } from "effect";
import { elementOf } from "@quack/ui/testing/dom";
import { describe, expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import type { Locator } from "vite-plus/test/browser";

import type { ReadonlyRequest } from "#/lib/readonly-request.ts";
import { createOverrides, failed } from "#/testing/overrides.ts";
import type { Overrides } from "#/testing/overrides.ts";
import { renderApp } from "#/testing/render-app.tsx";
import type { ApiHandler } from "#/testing/render-app.tsx";
import { said } from "#/testing/said.ts";

vi.setConfig({ testTimeout: 15_000 });

function todo(id: typeof TodoId.Encoded, title: string, completed = false): typeof Todo.Encoded {
  return {
    completed,
    createdAt: "2026-01-01T00:00:00.000Z",
    id,
    ownerId: "user-1",
    title,
  };
}

const NewTodo = Schema.Struct({ title: Schema.String });

const decodeNewTodo = Schema.decodeEffect(Schema.fromJsonString(NewTodo));

type Endpoint = "list" | "create" | "complete" | "remove";

function endpointOf(request: ReadonlyRequest): Endpoint {
  const { pathname } = new URL(request.url);

  if (request.method === "GET") return "list";

  if (request.method === "DELETE") return "remove";

  if (pathname.endsWith("/complete")) return "complete";

  return "create";
}

function idOf(request: ReadonlyRequest): string {
  return (
    new URL(request.url).pathname
      .replace(/\/complete$/u, "")
      .split("/")
      .at(-1) ?? ""
  );
}

/** The handler `answer`, once `release` has settled. */
function answerAfter(release: Promise<void>, answer: ApiHandler): ApiHandler {
  return async (request) => {
    await release;

    return await answer(request);
  };
}

interface SentRequest {
  readonly endpoint: Endpoint;
  readonly url: string;
  readonly body: unknown;
}

interface TodosApi extends Overrides<Endpoint> {
  readonly answer: Readonly<Record<Endpoint, ApiHandler>>;
  readonly handler: ApiHandler;
  /** Holds every request to `endpoint` until the returned function lets them through, answered as usual. */
  readonly hold: (endpoint: Endpoint) => () => void;
  readonly sent: (endpoint: Endpoint) => readonly SentRequest[];
}

/**
 * The Todos of the API, kept in memory. A test replaces how one endpoint answers with `override`, at any time, and
 * reaches the usual answer through `answer`.
 */
function todosApi(...initial: readonly (typeof Todo.Encoded)[]): TodosApi {
  let todos = [...initial];
  let lastId = todos.length;
  const requests: SentRequest[] = [];
  const overrides = createOverrides<Endpoint>();

  const answer: Record<Endpoint, ApiHandler> = {
    complete: (request) => {
      const id = idOf(request);
      todos = todos.map((one) => ({ ...one, completed: one.completed || one.id === id }));

      return Response.json(todos.find((one) => one.id === id));
    },
    create: async (request) => {
      const { title } = await Effect.runPromise(decodeNewTodo(await request.text()));
      lastId += 1;
      const created = todo(String(lastId), title);
      todos = [...todos, created];

      return Response.json(created);
    },
    list: () => Response.json(todos),
    remove: (request) => {
      todos = todos.filter((one) => one.id !== idOf(request));

      return new Response(null, { status: 204 });
    },
  };

  async function handler(request: ReadonlyRequest): Promise<Response> {
    const endpoint = endpointOf(request);
    const body: unknown = endpoint === "create" ? await request.clone().json() : undefined;
    requests.push({ body, endpoint, url: request.url });

    return await (overrides.answerOf(endpoint) ?? answer[endpoint])(request);
  }

  function hold(endpoint: Endpoint): () => void {
    const release: PromiseWithResolvers<void> = Promise.withResolvers();
    overrides.override(endpoint, answerAfter(release.promise, answer[endpoint]));

    return release.resolve;
  }

  function sent(endpoint: Endpoint): readonly SentRequest[] {
    return requests.filter((request) => request.endpoint === endpoint);
  }

  return { ...overrides, answer, handler, hold, sent };
}

interface TodosForm {
  readonly add: Locator;
  readonly input: Locator;
}

async function open(api: TodosApi, viewport: "desktop" | "phone" = "desktop"): Promise<TodosForm> {
  await renderApp("/app", { api: api.handler, viewport });

  return {
    add: page.getByRole("button", { name: "Add" }),
    input: page.getByRole("textbox", { name: "New todo" }),
  };
}

// The alerts of the list, not the live region of the toasts, also an alert, empty.
function todoAlerts(): Locator {
  return page.getByRole("list").getByRole("alert");
}

const addFailed = "Could not add the todo. Try again.";

/** The error of the form as shown, not as its status announces it. */
function shown(text: string): Element[] {
  return page
    .getByText(text)
    .elements()
    .filter((element) => element.tagName !== "OUTPUT");
}

describe("the Todos page", () => {
  it("counts the todos left to do", async () => {
    expect.hasAssertions();

    await open(todosApi(todo("1", "Ship it"), todo("2", "Write it", true), todo("3", "Test it")));

    await expect.element(page.getByRole("heading", { level: 1, name: "Todos" })).toBeVisible();
    await expect.element(page.getByText("2 left")).toBeVisible();
  });

  it("says it is loading while the list is on its way", async () => {
    expect.hasAssertions();

    const api = todosApi();
    const release = api.hold("list");
    await open(api);

    await expect.poll(said).toContain("Loading todos…");
    release();
  });

  it("shows an empty state when there is no todo", async () => {
    expect.hasAssertions();

    await open(todosApi());

    await expect.element(page.getByText("No todos yet")).toBeVisible();
  });

  it("names each control after its todo", async () => {
    expect.hasAssertions();

    await open(todosApi(todo("1", "Ship it"), todo("2", "Write it", true)));

    await expect
      .element(page.getByRole("checkbox", { name: "Complete Ship it" }))
      .not.toBeChecked();
    await expect.element(page.getByRole("checkbox", { name: "Complete Write it" })).toBeChecked();
    await expect.element(page.getByRole("button", { name: "Remove Ship it" })).toBeVisible();
  });

  it("shows the way to remove a todo on a phone's layout, with no hover to reveal it", async () => {
    expect.hasAssertions();

    await open(todosApi(todo("1", "Ship it")), "phone");

    const remove = page.getByRole("button", { name: "Remove Ship it" });
    await expect.element(remove).toBeVisible();
    expect(getComputedStyle(remove.element()).opacity).toBe("1");
  });

  it("offers to try again when the list cannot be loaded, and loads it on the retry", async () => {
    expect.hasAssertions();

    const api = todosApi(todo("1", "Ship it"));
    api.override("list", failed);
    await open(api);

    await expect
      .element(page.getByRole("alert").getByText("Could not load your todos"))
      .toBeVisible();
    await expect.element(page.getByText("Check your connection and try again.")).toBeVisible();

    api.restore("list");
    await page.getByRole("button", { name: "Try again" }).click();

    await expect.element(page.getByRole("checkbox", { name: "Complete Ship it" })).toBeVisible();
  });
});

async function submitTitle(
  input: { readonly fill: (text: string) => Promise<void> },
  title: string,
): Promise<void> {
  await input.fill(title);
  await userEvent.keyboard("{Enter}");
}

describe("adding a todo", () => {
  it("reports a blank title on the field, focuses it, and sends nothing", async () => {
    expect.hasAssertions();

    const api = todosApi();
    const { input, add } = await open(api);

    await add.click();

    await expect.element(input).toHaveFocus();
    await expect.element(input).toBeInvalid();
    await expect.element(input).toHaveAccessibleDescription("Title is required");
    expect(api.sent("create")).toStrictEqual([]);
  });

  it("drops the error once a title is typed", async () => {
    expect.hasAssertions();

    const { input, add } = await open(todosApi());

    await add.click();
    await expect.element(input).toBeInvalid();

    await userEvent.keyboard("Ship it");

    await expect.element(input).toBeValid();
    await expect.element(input).toHaveAccessibleDescription("");
  });

  it("reports a title over 120 characters, counted after trimming", async () => {
    expect.hasAssertions();

    const api = todosApi();
    const { input } = await open(api);

    await submitTitle(input, "x".repeat(121));

    await expect.element(input).toHaveAccessibleDescription("Title must be at most 120 characters");
    expect(api.sent("create")).toStrictEqual([]);

    await submitTitle(input, ` ${"x".repeat(120)} `);

    await expect.element(input).toHaveValue("");
    expect(api.sent("create").map(({ body }) => body)).toStrictEqual([{ title: "x".repeat(120) }]);
  });

  it("says the error when Enter is pressed in the field, which already has the focus", async () => {
    expect.hasAssertions();

    const { input } = await open(todosApi());

    await input.click();
    await userEvent.keyboard("{Enter}");

    await expect.poll(said).toContain("Title is required");
  });

  it("sends the trimmed title, clears the input, lists the todo, and announces it", async () => {
    expect.hasAssertions();

    const api = todosApi();
    const { input } = await open(api);

    await input.fill("  Ship it  ");
    await userEvent.keyboard("{Enter}");

    await expect.element(input).toHaveValue("");
    expect(api.sent("create").map(({ body }) => body)).toStrictEqual([{ title: "Ship it" }]);
    await expect.poll(said).toContain("Added Ship it");
    await expect.element(page.getByRole("checkbox", { name: "Complete Ship it" })).toBeVisible();
    await expect.element(page.getByText("1 left")).toBeVisible();
  });

  it("calls the API on the page's own origin, under /api", async () => {
    expect.hasAssertions();

    const api = todosApi();
    const { input } = await open(api);

    await input.fill("Ship it");
    await userEvent.keyboard("{Enter}");

    await expect.element(input).toHaveValue("");
    expect(api.sent("create").map(({ url }) => url)).toStrictEqual([
      `${location.origin}/api/todos`,
    ]);
  });

  it("keeps the title when the request fails, and drops the error on the next edit", async () => {
    expect.hasAssertions();

    const api = todosApi();
    api.override("create", failed);
    const { input } = await open(api);

    await submitTitle(input, "Ship it");

    await expect.poll(said).toContain(addFailed);
    expect(shown(addFailed)).toHaveLength(1);
    await expect.element(input).toHaveValue("Ship it");

    await userEvent.keyboard("!");
    await expect.poll(() => page.getByText(addFailed).elements()).toEqual([]);
  });

  it("adds the todo on a retry after a failure", async () => {
    expect.hasAssertions();

    const api = todosApi();
    api.override("create", failed);
    const { input } = await open(api);
    await submitTitle(input, "Ship it");
    await expect.poll(() => shown(addFailed)).toHaveLength(1);

    api.restore("create");
    await userEvent.keyboard("{Enter}");

    await expect.element(input).toHaveValue("");
    expect(page.getByText(addFailed).elements()).toStrictEqual([]);
  });

  it("submits once while a request is running, and keeps what was typed meanwhile", async () => {
    expect.hasAssertions();

    const api = todosApi();
    const release = api.hold("create");
    const { input, add } = await open(api);

    await input.fill("First");
    await userEvent.keyboard("{Enter}");
    await expect.element(add).toHaveAttribute("aria-disabled", "true");
    await userEvent.keyboard(" and more{Enter}");
    // The button ignores Enter and clicks while submitting; a script or another control may still submit.
    elementOf(HTMLInputElement, input.element()).form?.requestSubmit();
    release();

    await expect.element(add).not.toHaveAttribute("aria-disabled");
    await expect.element(input).toHaveValue("First and more");
    expect(api.sent("create")).toHaveLength(1);
  });

  it("does not report a draft emptied during the request, and leaves the focus alone", async () => {
    expect.hasAssertions();

    const api = todosApi();
    const release = api.hold("create");
    const { input, add } = await open(api);

    await input.fill("First");
    await userEvent.keyboard("{Enter}");
    await input.clear();
    await userEvent.tab();
    release();

    await expect.element(add).not.toHaveAttribute("aria-disabled");
    expect(page.getByText("Title is required").elements()).toStrictEqual([]);
    await expect.element(add).toHaveFocus();
  });
});

describe("completing and removing a todo", () => {
  it("shows a todo completed once the API has completed it", async () => {
    expect.hasAssertions();

    await open(todosApi(todo("1", "Ship it")));

    await page.getByRole("checkbox", { name: "Complete Ship it" }).click();

    await expect.element(page.getByRole("checkbox", { name: "Complete Ship it" })).toBeChecked();
    await expect.element(page.getByText("0 left")).toBeVisible();
  });

  it("keeps a row disabled while its own request runs, whatever the other rows do", async () => {
    expect.hasAssertions();

    const api = todosApi(todo("1", "Ship it"), todo("2", "Write it"));
    const release = api.hold("remove");

    await open(api);
    const removeShip = page.getByRole("button", { name: "Remove Ship it" });
    const removeWrite = page.getByRole("button", { name: "Remove Write it" });
    const completeShip = page.getByRole("checkbox", { name: "Complete Ship it" });

    await removeShip.click();
    await expect.element(removeShip).toBeDisabled();
    await expect.element(completeShip).toBeDisabled();
    await expect.element(removeWrite).toBeEnabled();
    await removeWrite.click();

    await expect.element(removeShip).toBeDisabled();
    await expect.element(removeWrite).toBeDisabled();
    expect(api.sent("remove")).toHaveLength(2);

    release();
    await expect.element(page.getByText("No todos yet")).toBeVisible();
  });

  it("keeps a row disabled while its todo is being completed", async () => {
    expect.hasAssertions();

    const api = todosApi(todo("1", "Ship it"));
    const release = api.hold("complete");
    await open(api);
    const complete = page.getByRole("checkbox", { name: "Complete Ship it" });
    const remove = page.getByRole("button", { name: "Remove Ship it" });

    await complete.click();

    await expect.element(complete).toBeDisabled();
    await expect.element(remove).toBeDisabled();
    release();
    await expect.element(complete).toBeChecked();
    await expect.element(remove).toBeEnabled();
    expect(api.sent("remove")).toStrictEqual([]);
  });

  it("says when a todo cannot be completed, and keeps it to do", async () => {
    expect.hasAssertions();

    const api = todosApi(todo("1", "Ship it"));
    api.override("complete", failed);
    await open(api);

    await page.getByRole("checkbox", { name: "Complete Ship it" }).click();

    await expect
      .element(todoAlerts())
      .toHaveTextContent("Could not complete this todo. Try again.");
    await expect
      .element(page.getByRole("checkbox", { name: "Complete Ship it" }))
      .not.toBeChecked();
  });

  it("says when a todo cannot be removed, and keeps it", async () => {
    expect.hasAssertions();

    const api = todosApi(todo("1", "Ship it"));
    api.override("remove", failed);
    await open(api);

    await page.getByRole("button", { name: "Remove Ship it" }).click();

    await expect.element(todoAlerts()).toHaveTextContent("Could not remove this todo. Try again.");
    await expect.element(page.getByRole("checkbox", { name: "Complete Ship it" })).toBeVisible();
  });

  it("drops the failure of one request with the next, of the other kind", async () => {
    expect.hasAssertions();

    const api = todosApi(todo("1", "Ship it"));
    api.override("complete", failed);
    const release = api.hold("remove");
    await open(api);
    await page.getByRole("checkbox", { name: "Complete Ship it" }).click();
    await expect.element(todoAlerts()).toBeVisible();

    await page.getByRole("button", { name: "Remove Ship it" }).click();

    await expect.poll(() => todoAlerts().elements()).toEqual([]);
    await expect.element(page.getByRole("checkbox", { name: "Complete Ship it" })).toBeVisible();
    release();
    await expect.element(page.getByText("No todos yet")).toBeVisible();
  });
});

describe("refreshing the list", () => {
  it("keeps the todos already loaded when a refetch fails, and says so", async () => {
    expect.hasAssertions();

    const api = todosApi(todo("1", "Ship it"));
    await open(api);
    await expect.element(page.getByRole("checkbox", { name: "Complete Ship it" })).toBeVisible();

    api.override("list", failed);
    api.override("complete", failed);
    await page.getByRole("checkbox", { name: "Complete Ship it" }).click();

    await expect.element(page.getByText("Could not complete this todo. Try again.")).toBeVisible();

    const refreshFailed = page
      .getByRole("alert")
      .filter({ hasText: "Could not refresh your todos." });

    await expect.element(refreshFailed).toBeVisible();
    expect(api.sent("list")).toHaveLength(2);
    await expect.element(page.getByRole("checkbox", { name: "Complete Ship it" })).toBeVisible();
    expect(page.getByText("Could not load your todos").elements()).toStrictEqual([]);

    api.restore("list");
    api.restore("complete");
    await api.answer.complete(new Request(`${location.origin}/api/todos/1/complete`));
    await refreshFailed.getByRole("button", { name: "Try again" }).click();

    await expect.element(page.getByRole("checkbox", { name: "Complete Ship it" })).toBeChecked();
    expect(page.getByText("Could not refresh your todos.").elements()).toStrictEqual([]);
  });

  it("says a failed refresh over an empty list too", async () => {
    expect.hasAssertions();

    const api = todosApi();
    const { input } = await open(api);
    await expect.element(page.getByText("No todos yet")).toBeVisible();

    api.override("list", failed);
    await input.fill("Ship it");
    await userEvent.keyboard("{Enter}");

    await expect
      .element(page.getByRole("alert").filter({ hasText: "Could not refresh your todos." }))
      .toBeVisible();
  });
});
