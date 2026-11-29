import { Effect } from "effect";
import type { ManagedRuntime } from "effect";
import type { HttpApi, HttpApiClient, HttpApiEndpoint, HttpApiGroup } from "effect/http-api";

import { makeProcedure } from "#/procedure.ts";
import type { Procedure, ProcedureKey } from "#/procedure.ts";

export type EndpointProcedure<Endpoint extends HttpApiEndpoint.ConstraintRequest, ER> =
  HttpApiClient.Client.MethodReturn<
    Endpoint,
    never,
    never,
    "decoded-only",
    never
  > extends Effect.Effect<infer A, infer E, infer _R>
    ? Procedure<
        HttpApiEndpoint.ClientRequest<
          Endpoint["~Params"],
          Endpoint["~Query"],
          Endpoint["~Payload"],
          Endpoint["~Headers"],
          "decoded-only"
        >,
        A,
        E | ER
      >
    : never;

export type GroupProcedures<Group extends HttpApiGroup.Constraint, ER> = {
  readonly key: () => ProcedureKey;
} & (Group["endpoints"] extends infer Endpoints extends Readonly<
  Record<string, HttpApiEndpoint.ConstraintRequest>
>
  ? { readonly [Name in keyof Endpoints]: EndpointProcedure<Endpoints[Name], ER> }
  : unknown);

export type HttpApiProcedures<Groups extends HttpApiGroup.Constraint, ER = never> = {
  readonly [
    Group in Extract<Groups, { readonly topLevel: false }> as HttpApiGroup.Identifier<Group>
  ]: GroupProcedures<Group, ER>;
} & {
  readonly [
    Endpoint in Extract<
      HttpApiGroup.Endpoints<Extract<Groups, { readonly topLevel: true }>>,
      HttpApiEndpoint.ConstraintRequest
    > as Endpoint["identifier"]
  ]: EndpointProcedure<Endpoint, ER>;
};

/** `Groups` is only a type constraint; at runtime every group carries its top-level flag. */
interface RuntimeGroup extends HttpApiGroup.Constraint {
  readonly topLevel: boolean;
}

type EndpointRequest = HttpApiEndpoint.ClientRequest<never, never, never, never, "decoded-only">;

/** At runtime an endpoint takes the request its schemas describe, or nothing. */
type RuntimeInput = EndpointRequest | undefined;

type RuntimeCall = (input: RuntimeInput) => Effect.Effect<unknown, unknown>;

/** The client nests its methods like the groups and endpoints of the API. */
interface ClientNode {
  readonly [name: string]: ClientNode | RuntimeCall;
}

type RuntimeProcedure = Procedure<RuntimeInput, unknown, unknown>;

interface ProcedureNode {
  [name: string]: ProcedureNode | RuntimeProcedure | (() => ProcedureKey);
}

/** The client nests its methods exactly like the path. */
function endpointOf(client: ClientNode, path: readonly string[], name: string): RuntimeCall {
  let owner = client;

  for (const key of path.slice(0, -1)) {
    owner = owner[key] as ClientNode;
  }

  return owner[name] as RuntimeCall;
}

export const makeHttpApiProcedures = <
  ApiId extends string,
  Groups extends HttpApiGroup.Constraint,
  R,
  ER,
>(
  api: HttpApi.HttpApi<ApiId, Groups>,
  options: {
    readonly client: Effect.Effect<HttpApiClient.Client<Groups>, never, R>;
    readonly runtime: ManagedRuntime.ManagedRuntime<R, ER>;
  },
): HttpApiProcedures<Groups, ER> => {
  const root: ProcedureNode = {};

  for (const group of Object.values(api.groups) as readonly RuntimeGroup[]) {
    const groupPath = group.topLevel ? [] : [group.identifier];
    const node: ProcedureNode = group.topLevel ? root : { key: () => [groupPath] };

    if (!group.topLevel) root[group.identifier] = node;

    for (const name of Object.keys(group.endpoints)) {
      if (name in node) {
        throw new Error(`Endpoint "${[...groupPath, name].join(".")}" collides with another key.`);
      }

      const path = [...groupPath, name];
      node[name] = makeProcedure(
        path,
        (input: RuntimeInput) =>
          options.client.pipe(
            Effect.flatMap((client) => endpointOf(client as ClientNode, path, name)(input)),
          ),
        async (effect, runOptions) => await options.runtime.runPromiseExit(effect, runOptions),
      );
    }
  }

  return root as HttpApiProcedures<Groups, ER>;
};
