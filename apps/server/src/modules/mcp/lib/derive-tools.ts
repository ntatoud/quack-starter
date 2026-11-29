import { Authentication } from "@quack/contracts/identity/authentication";
import { McpTool } from "@quack/contracts/mcp-tool";
import { Context, Effect, identity, Option, Result, Schema, SchemaAST } from "effect";
import { Tool } from "effect/ai";
import { constUndefined } from "effect/Function";
import { HttpApi, HttpApiSchema, OpenApi } from "effect/http-api";
import type { HttpApiEndpoint, HttpApiGroup, HttpApiMiddleware } from "effect/http-api";

import { McpCaller } from "#/modules/permissions/index.ts";

/** What a tool answers when its endpoint fails with an error of its own, or a Permission is missing. */
const ToolFailure = Schema.Struct({ _tag: Schema.String, message: Schema.String });

type Fields = Readonly<Record<string, Schema.Top>>;

/** The input fields of an endpoint by the part of the request they go in, and why it cannot be a tool. */
interface RequestFields {
  readonly parts: Partial<Record<"params" | "query" | "payload", Fields>>;
  readonly problems: string[];
}

interface ToolBehavior {
  readonly destructive: boolean;
  readonly idempotent: boolean;
  readonly readOnly: boolean;
}

// MCP wants an object as structured content.
const successWrappers = {
  items: {
    schema: (success: Schema.Top): Schema.Struct<{ readonly items: Schema.Top }> =>
      Schema.Struct({ items: success }),
    toResult: (items: Schema.Json): Schema.Json => ({ items }),
  },
  none: { schema: (_success: Schema.Top): Schema.Void => Schema.Void, toResult: constUndefined },
  object: { schema: (success: Schema.Top): Schema.Top => success, toResult: identity },
};

type SuccessWrapper = (typeof successWrappers)[keyof typeof successWrappers];

function successWrapper(schemas: readonly Schema.Top[]): Option.Option<SuccessWrapper> {
  const [schema] = schemas;

  if (schemas.length !== 1 || schema === undefined) return Option.none();

  if (HttpApiSchema.isNoContent(schema.ast)) return Option.some(successWrappers.none);
  const encoded = SchemaAST.toEncoded(schema.ast);

  if (SchemaAST.isArrays(encoded)) return Option.some(successWrappers.items);

  if (SchemaAST.isObjects(encoded)) return Option.some(successWrappers.object);

  return Option.none();
}

// An endpoint keeps its params, query, and payload as the codecs of the wire (`Schema.toCodecStringTree`,
// `Schema.toCodecJson`), which keep the schema they were derived from as `schema`.
function withoutWireCodecs(schema: Schema.Top): Schema.Top {
  if ("schema" in schema && Schema.isSchema(schema.schema)) return withoutWireCodecs(schema.schema);

  return schema;
}

function fieldsOf(value: unknown): Fields | undefined {
  if (typeof value !== "object" || value === null) return undefined;

  const fields: Record<string, Schema.Top> = {};

  for (const [key, field] of Object.entries(value)) {
    if (!Schema.isSchema(field)) return undefined;
    fields[key] = field;
  }

  return fields;
}

function structFields(schema: Schema.Top): Fields | undefined {
  const struct = withoutWireCodecs(schema);

  if (!SchemaAST.isObjects(struct.ast) || !("fields" in struct)) return undefined;

  return fieldsOf(struct.fields);
}

function jsonPayloadFields(endpoint: HttpApiEndpoint.Top): Fields | undefined {
  const [payload, ...others] = endpoint.payload.values();

  if (
    payload === undefined ||
    others.length > 0 ||
    payload.encoding._tag !== "Json" ||
    payload.schemas.length !== 1
  ) {
    return undefined;
  }

  return structFields(payload.schemas[0]);
}

/** The fields of each part of the request the endpoint reads, or why a tool cannot take them as input. */
function requestFields(name: string, endpoint: HttpApiEndpoint.Top): RequestFields {
  const parts: Partial<Record<keyof EndpointRequest, Fields>> = {};
  const problems: string[] = [];

  for (const [part, schema] of [
    ["params", endpoint.params],
    ["query", endpoint.query],
  ] as const) {
    if (schema !== undefined) {
      const fields = structFields(schema);

      if (fields === undefined) problems.push(`${name} takes ${part} that are not a Struct`);
      else parts[part] = fields;
    }
  }

  if (endpoint.payload.size > 0) {
    const fields = jsonPayloadFields(endpoint);

    if (fields === undefined) problems.push(`${name} takes a payload that is not a JSON object`);
    else parts.payload = fields;
  }

  const seen = new Set<string>();

  for (const field of Object.values(parts).flatMap((fields) => Object.keys(fields))) {
    if (seen.has(field)) problems.push(`${name} has the input field ${field} twice`);
    seen.add(field);
  }

  return { parts, problems };
}

/** An endpoint's hints refine its group's, rather than replace them; the method gives what neither says. */
function toolBehavior(group: HttpApiGroup.Top, endpoint: HttpApiEndpoint.Top): ToolBehavior {
  const hints = {
    ...Option.getOrUndefined(Context.getOption(group.annotations, McpTool)),
    ...Option.getOrUndefined(Context.getOption(endpoint.annotations, McpTool)),
  };

  const { method } = endpoint;

  return {
    destructive: hints.destructive ?? method === "DELETE",
    idempotent: hints.idempotent ?? (method === "PUT" || method === "DELETE"),
    readOnly: hints.readOnly ?? method === "GET",
  };
}

function requestOf(
  parts: Partial<Record<keyof EndpointRequest, Fields>>,
  args: ToolInput,
): EndpointRequest {
  return Object.fromEntries(
    Object.entries(parts).map(([part, fields]: readonly [string, Fields]) => [
      part,
      Object.fromEntries(
        Object.keys(fields).flatMap((field) => {
          const value = args[field];

          if (value === undefined) return [];

          return [[field, value]];
        }),
      ),
    ]),
  );
}

// An empty Struct accepts arrays too, so its JSON Schema has no object root.
function parametersOf(input: Fields): typeof Tool.EmptyParams | Schema.Struct<Fields> {
  if (Object.keys(input).length === 0) return Tool.EmptyParams;

  return Schema.Struct(input);
}

function deriveTool(options: {
  readonly group: HttpApiGroup.Top;
  readonly endpoint: HttpApiEndpoint.Top;
  readonly middleware: ReadonlySet<HttpApiMiddleware.AnyService>;
  readonly successes: ReadonlyMap<number, readonly Schema.Top[]>;
  readonly errors: ReadonlyMap<number, readonly Schema.Top[]>;
}): Result.Result<DerivedTool, readonly string[]> {
  const { group, endpoint } = options;
  const name = `${group.identifier}_${endpoint.identifier}`;
  const description = Context.getOption(endpoint.annotations, OpenApi.Description);
  const successSchemas = [...options.successes.values()].flat();
  const wrapper = successWrapper(successSchemas);
  const { parts, problems } = requestFields(name, endpoint);

  if (
    ![...options.middleware].some(({ key }: { readonly key: string }) => key === Authentication.key)
  ) {
    problems.push(`${name} is not behind Authentication`);
  }

  if (Option.isNone(description)) problems.push(`${name} has no OpenApi.Description`);

  if (Option.isNone(wrapper)) {
    problems.push(`${name} answers with what a tool cannot wrap in an object`);
  }

  if (
    problems.length > 0 ||
    Option.isNone(description) ||
    Option.isNone(wrapper) ||
    successSchemas[0] === undefined
  ) {
    return Result.fail(problems);
  }

  const input: Fields = Object.fromEntries(
    Object.values(parts).flatMap((fields) => Object.entries(fields)),
  );

  const behavior = toolBehavior(group, endpoint);

  return Result.succeed({
    endpoint,
    errors: [...options.errors.values()].flat(),
    group,
    toRequest: (args) => requestOf(parts, args),
    toResult: wrapper.value.toResult,
    tool: Tool.make(name, {
      dependencies: [McpCaller],
      description: description.value,
      failure: ToolFailure,
      parameters: parametersOf(input),
      success: wrapper.value.schema(successSchemas[0]),
    })
      .annotate(Tool.Readonly, behavior.readOnly)
      .annotate(Tool.Destructive, behavior.destructive)
      .annotate(Tool.Idempotent, behavior.idempotent)
      .annotate(Tool.OpenWorld, false),
  });
}

/** The endpoint each tool calls, by the tool's name. */
export function endpointsByTool(tools: readonly DerivedTool[]): Map<string, HttpApiEndpoint.Top> {
  return new Map<string, HttpApiEndpoint.Top>(
    tools.map(({ tool, endpoint }) => [tool.name, endpoint]),
  );
}

/** What a tool is called with: the fields of its endpoint's params, query, and payload, in one record. */
export type ToolInput = Readonly<Record<string, Schema.Json>>;

/** What an endpoint answers a tool with: nothing for a `NoContent`. */
export type ToolSuccess = Schema.Json | undefined;

/** The parts of a request an endpoint reads its input from, each a record of its fields. */
export type EndpointRequest = Partial<Record<"params" | "query" | "payload", ToolInput>>;

export interface DerivedTool {
  readonly tool: Tool.Any;
  readonly group: HttpApiGroup.Top;
  readonly endpoint: HttpApiEndpoint.Top;
  /** What the endpoint and its middleware declare they fail with. */
  readonly errors: readonly Schema.Top[];
  /** Splits the tool's input between the parts of the endpoint's request. */
  readonly toRequest: (input: ToolInput) => EndpointRequest;
  /** Turns the endpoint's success into the tool's. */
  readonly toResult: (success: Schema.Json) => ToolSuccess;
}

/**
 * Derives a tool from each endpoint that opts in with `McpTool`. Dies, so the server does not start,
 * on an endpoint no tool can stand for, naming every such endpoint and why.
 */
export function deriveTools<Id extends string, Groups extends HttpApiGroup.Constraint>(
  api: HttpApi.HttpApi<Id, Groups>,
): Effect.Effect<DerivedTool[]> {
  return Effect.suspend(() => {
    const tools: DerivedTool[] = [];
    const problems: string[] = [];
    HttpApi.reflect(api, {
      onEndpoint: (endpoint) => {
        if (Option.isNone(Context.getOption(endpoint.mergedAnnotations, McpTool))) return;
        Result.match(deriveTool(endpoint), {
          onFailure: (endpointProblems) => problems.push(...endpointProblems),
          onSuccess: (tool) => tools.push(tool),
        });
      },
      onGroup: () => {
        // A group stands for no tool: only its endpoints do.
      },
    });

    if (problems.length > 0) {
      return Effect.die(new Error(`No MCP tool can stand for:\n${problems.join("\n")}`));
    }

    return Effect.succeed(tools);
  });
}

export { ToolFailure };
