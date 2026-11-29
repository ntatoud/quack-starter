import { promises } from "node:dns";
import { BlockList, isIP } from "node:net";

import { NodeHttpClient } from "@effect/platform-node";
import { Effect, Layer, Option, Predicate, Schema } from "effect";
import { HttpClient, HttpClientError } from "effect/http";
import type { HttpClientRequest } from "effect/http";

import { ServerConfig } from "#/config.ts";

function familyOf(address: string): "ipv6" | "ipv4" {
  if (isIP(address) === 6) return "ipv6";

  return "ipv4";
}

// The private, loopback, and special-use ranges of the IANA registries (RFC 6890 and its updates):
// none is a public server's, and reaching one would let a request probe Quack's own network. One list
// per family: Node checks an IPv4 address against IPv4-mapped IPv6 rules too, so `::ffff:0:0/96` in a
// shared list would refuse every IPv4 address.
const notPublic = { ipv4: new BlockList(), ipv6: new BlockList() };

for (const [network, prefix] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.88.99.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 4],
  ["240.0.0.0", 4],
] as const) {
  notPublic.ipv4.addSubnet(network, prefix, "ipv4");
}

for (const [network, prefix] of [
  ["::", 128],
  ["::1", 128],
  // IPv4-mapped and translated addresses reach an IPv4 address of any range.
  ["::ffff:0:0", 96],
  ["64:ff9b::", 96],
  ["64:ff9b:1::", 48],
  ["100::", 64],
  ["2001::", 23],
  ["2001:db8::", 32],
  ["2002::", 16],
  ["3fff::", 20],
  ["fc00::", 7],
  ["fe80::", 10],
  ["ff00::", 8],
] as const) {
  notPublic.ipv6.addSubnet(network, prefix, "ipv6");
}

const loopback = new BlockList();

loopback.addSubnet("127.0.0.0", 8, "ipv4");

loopback.addAddress("::1", "ipv6");

function reachable(allowLoopback: boolean) {
  return (address: string): boolean => {
    const family = familyOf(address);

    return (
      (allowLoopback && loopback.check(address, family)) ||
      !notPublic[family].check(address, family)
    );
  };
}

/** Why a host is refused, as the `Error` Node's `lookup` callback takes. */
const LookupRefused = Schema.TaggedStruct("LookupRefused", { error: Schema.instanceOf(Error) });

function refuse(message: string): Effect.Effect<never, typeof LookupRefused.Type> {
  return Effect.fail(LookupRefused.make({ error: new Error(message) }));
}

/**
 * Resolves as Node does, then refuses the host if any of its addresses is not reachable. Node's `lookup`
 * option takes a callback: the one place this module speaks it.
 */
function guardedLookup(
  isReachable: (address: string) => boolean,
): NonNullable<NodeHttpClient.HttpAgentOptions["lookup"]> {
  return (hostname, options, reply) => {
    const resolved = Effect.gen(function* resolve() {
      const addresses = yield* Effect.tryPromise({
        catch: (error) =>
          LookupRefused.make({
            error: Option.getOrElse(
              Option.liftPredicate(error, Predicate.isError),
              () => new Error(String(error)),
            ),
          }),
        try: async () => await promises.lookup(hostname, { ...options, all: true }),
      });

      const [first] = addresses;

      if (first === undefined) return yield* refuse(`${hostname} has no address`);
      const refused = addresses.find(({ address }) => !isReachable(address));

      if (refused !== undefined) {
        return yield* refuse(`${hostname} resolves to ${refused.address}, not a public address`);
      }

      return { addresses, first };
    });

    Effect.runFork(
      Effect.match(resolved, {
        onFailure: ({ error }) => {
          reply(error, "", 0);
        },
        onSuccess: ({ addresses, first }) => {
          if (options.all === true) reply(null, addresses);
          else reply(null, first.address, first.family);
        },
      }),
    );
  };
}

function refusedLiteral(
  request: HttpClientRequest.HttpClientRequest,
  address: string,
): HttpClientError.HttpClientError {
  return new HttpClientError.HttpClientError({
    reason: new HttpClientError.TransportError({
      description: `${address} is not a public address`,
      request,
    }),
  });
}

/**
 * The `HttpClient` that fetches AI Clients' documents: through `node:http`, which follows no
 * redirect, and only to public addresses, checked as the connection is made so that a host cannot
 * resolve to one address when checked and another when reached. With `AI_CLIENT_LOOPBACK_HTTP`,
 * loopback addresses are reachable too.
 */
export const AiClientHttpClient = Layer.unwrap(
  Effect.gen(function* AiClientHttpClient() {
    const isReachable = reachable(yield* ServerConfig.allowLoopbackHttpAiClients);

    const nodeHttpClient = NodeHttpClient.layerNodeHttpOptions({
      lookup: guardedLookup(isReachable),
    });

    return Layer.effect(
      HttpClient.HttpClient,
      HttpClient.HttpClient.pipe(
        Effect.map((client) =>
          HttpClient.mapRequestEffect(client, (request) => {
            // Node resolves no name for an address in the URL, so the lookup never sees it.
            const address = new URL(request.url).hostname.replace(
              /^\[(?<literal>.*)\]$/u,
              "$<literal>",
            );

            if (isIP(address) !== 0 && !isReachable(address)) {
              return Effect.fail(refusedLiteral(request, address));
            }

            return Effect.succeed(request);
          }),
        ),
      ),
    ).pipe(Layer.provide(nodeHttpClient));
  }),
);
