import { assert, it } from "@effect/vitest";
import type { Permission } from "@quack/contracts/permission";
import { Api } from "@quack/contracts/api";
import { Effect, Layer, Schema } from "effect";
import { McpProtocol, McpServer, McpTest } from "effect/ai";

import { contractTools } from "#/modules/mcp/lib/contract-tools.ts";
import { deriveTools } from "#/modules/mcp/lib/derive-tools.ts";
import { accessTo, McpCaller } from "#/modules/permissions/index.ts";
import { aUser, testApi } from "#/modules/testing/index.ts";

const everyTodosPermission: readonly Permission[] = ["todos:list", "todos:write", "todos:delete"];

/** An MCP client whose every request comes from a Grant of a new stored User, holding `permissions`. */
function clientWith(permissions: readonly Permission[] = everyTodosPermission) {
  return Effect.gen(function* runClientWith() {
    const user = yield* aUser();

    const asCaller = McpServer.middleware<{ provides: McpCaller }>()((effect) =>
      Effect.provideService(effect, McpCaller, { permissions: new Set(permissions), user }),
    );

    const tools = contractTools(yield* deriveTools(Api));

    const client = yield* McpTest.makeClient(tools.pipe(Layer.provide(asCaller.layer)), {
      protocols: [McpProtocol.v2026_07_28],
    });

    return { client, user };
  });
}

const TextBlock = Schema.Struct({ text: Schema.String });
const isTextBlocks = Schema.is(Schema.Array(TextBlock));

const CreatedTodo = Schema.Struct({ createdAt: Schema.String, id: Schema.String });
const isCreatedTodo = Schema.is(CreatedTodo);

function textOf(content: readonly unknown[]): string {
  const blocks: unknown = content;

  assert(isTextBlocks(blocks), "the tool answers with text");

  return blocks.map(({ text }) => text).join("");
}

it.layer(testApi())("ContractTools", (test) => {
  test.effect("lists the tools of the Todos, with their description, input, and hints", () =>
    Effect.gen(function* listsToolsTodosTheir() {
      const { client } = yield* clientWith();

      const { tools } = yield* client.listTools();

      assert.deepStrictEqual(
        tools.map(({ name, description, annotations }) => ({
          description,
          destructive: annotations?.destructiveHint,
          idempotent: annotations?.idempotentHint,
          name,
          readOnly: annotations?.readOnlyHint,
        })),
        [
          {
            description: "Lists the Todos of the Current User, oldest first.",
            destructive: false,
            idempotent: false,
            name: "todos_list",
            readOnly: true,
          },
          {
            description: "Creates a Todo with this title, not completed yet.",
            destructive: false,
            idempotent: false,
            name: "todos_create",
            readOnly: false,
          },
          {
            description: "Marks the Todo with this id as completed.",
            destructive: false,
            idempotent: true,
            name: "todos_complete",
            readOnly: false,
          },
          {
            description: "Removes the Todo with this id, for good.",
            destructive: true,
            idempotent: true,
            name: "todos_remove",
            readOnly: false,
          },
        ],
      );
      const complete = tools.find(({ name }) => name === "todos_complete");
      assert.deepStrictEqual(complete?.inputSchema.required, ["id"]);
      assert.deepStrictEqual(Object.keys(complete?.inputSchema.properties ?? {}), ["id"]);
    }),
  );

  test.effect("creates a Todo the caller owns, and lists it wrapped as { items }", () =>
    Effect.gen(function* createsTodoCallerOwns() {
      const { client, user } = yield* clientWith();

      const created = yield* client.callTool({
        arguments: { title: "Ship it" },
        name: "todos_create",
      });

      const listed = yield* client.callTool({ arguments: {}, name: "todos_list" });

      assert.isFalse(created.isError);
      assert.deepInclude(created.structuredContent, {
        completed: false,
        ownerId: user.id,
        title: "Ship it",
      });
      const content = created.structuredContent;

      assert(isCreatedTodo(content), "the tool answers with the created Todo");

      const { createdAt } = content;
      assert.isString(createdAt);
      assert.deepStrictEqual(listed.structuredContent, { items: [created.structuredContent] });
    }),
  );

  test.effect("removes a Todo, and answers with no structured content", () =>
    Effect.gen(function* removesTodoAnswersNo() {
      const { client } = yield* clientWith();

      const created = yield* client.callTool({
        arguments: { title: "Gone" },
        name: "todos_create",
      });

      const content = created.structuredContent;

      assert(isCreatedTodo(content), "the tool answers with the created Todo");

      const { id } = content;

      const removed = yield* client.callTool({ arguments: { id }, name: "todos_remove" });
      const listed = yield* client.callTool({ arguments: {}, name: "todos_list" });

      assert.isFalse(removed.isError);
      assert.isUndefined(removed.structuredContent);
      assert.deepStrictEqual(listed.structuredContent, { items: [] });
    }),
  );

  test.effect("answers a Todo of another Owner as an error result, with its tag and message", () =>
    Effect.gen(function* answersTodoAnotherOwner() {
      const owner = yield* clientWith();
      const other = yield* clientWith();

      const created = yield* owner.client.callTool({
        arguments: { title: "Mine" },
        name: "todos_create",
      });

      const content = created.structuredContent;

      assert(isCreatedTodo(content), "the tool answers with the created Todo");

      const { id } = content;

      const result = yield* other.client.callTool({ arguments: { id }, name: "todos_complete" });

      assert.isTrue(result.isError);
      assert.deepStrictEqual(JSON.parse(textOf(result.content)), {
        _tag: "TodoNotFound",
        message: `No Todo has the id ${id}`,
      });
    }),
  );

  test.effect("lists the tools whose Permission the Grant lacks, and refuses a call to one", () =>
    Effect.gen(function* listsToolsWhosePermission() {
      const { client } = yield* clientWith(["todos:list"]);

      const { tools } = yield* client.listTools();

      const refused = yield* client.callTool({
        arguments: { title: "Not allowed" },
        name: "todos_create",
      });

      const listed = yield* client.callTool({ arguments: {}, name: "todos_list" });

      assert.includeMembers(
        tools.map(({ name }) => name),
        ["todos_list", "todos_create", "todos_complete", "todos_remove"],
      );
      assert.isTrue(refused.isError);
      assert.deepStrictEqual(JSON.parse(textOf(refused.content)), {
        _tag: "Forbidden",
        message: "The Permission todos:write is required",
      });
      assert.deepStrictEqual(listed.structuredContent, { items: [] });
    }),
  );

  // No tool stands for such an endpoint today: every tool is of the Todos, whose Permissions a Grant may all hold.
  test.effect("refuses, not steps up, a call no Grant may make: asking again would loop", () =>
    Effect.gen(function* refusesNotStepsUp() {
      const user = yield* aUser();

      assert.deepStrictEqual(
        yield* accessTo(Api.groups.users.endpoints.list, {
          permissions: new Set(["todos:list"]),
          user,
        }),
        { _tag: "Refused" },
      );
    }),
  );
});
