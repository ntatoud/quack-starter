import { Cache, Clock, DateTime, Duration, Effect, Exit, Option, Schema, Stream } from "effect";
import { HttpClient, HttpClientRequest } from "effect/http";
import type { HttpClientResponse } from "effect/http";

// A document is a few fields: anything larger is not one, and must not hold the server.
const maxBytes = 5 * 1024;
const fetchTimeout = Duration.seconds(5);

// Bounds how long a document the AI Client changed, a redirect URI it dropped among them, stays trusted.
const longestFreshness = Duration.days(1);
const cachedDocuments = 1000;

const AiClientDocumentUnavailable = Schema.TaggedStruct("AiClientDocumentUnavailable", {
  reason: Schema.String,
});

type AiClientDocumentUnavailable = typeof AiClientDocumentUnavailable.Type;

interface FetchedDocument {
  readonly document: Schema.Json;
  readonly freshness: Duration.Duration;
}

function unavailable(reason: string): AiClientDocumentUnavailable {
  return AiClientDocumentUnavailable.make({ reason });
}

function secondsIn(directives: readonly string[], name: string): number | undefined {
  const directive = directives.find((candidate) => candidate.startsWith(`${name}=`));
  const seconds = Number(directive?.slice(name.length + 1));

  if (directive === undefined || !Number.isInteger(seconds)) return undefined;

  return seconds;
}

/** The lifetime `Expires` gives, counted from the response's `Date`, or from now without one. */
function secondsUntilExpires(
  headers: HttpClientResponse.HttpClientResponse["headers"],
  nowMillis: number,
): number {
  const { date: dateHeader, expires: expiresHeader } = headers;
  const expires = Option.flatMap(Option.fromNullishOr(expiresHeader), DateTime.make);
  const date = Option.flatMap(Option.fromNullishOr(dateHeader), DateTime.make);

  return Option.match(expires, {
    onNone: () => 0,
    onSome: (until) =>
      (DateTime.toEpochMillis(until) -
        Option.match(date, { onNone: () => nowMillis, onSome: DateTime.toEpochMillis })) /
      1000,
  });
}

/**
 * How long the document may be reused (RFC 9111 s4.2): its lifetime by `s-maxage`, `max-age`, or
 * `Expires`, less its `Age`. Zero when the headers give none: no heuristic freshness.
 */
function freshnessOf(
  response: HttpClientResponse.HttpClientResponse,
  nowMillis: number,
): Duration.Duration {
  const { headers } = response;
  const { age } = headers;

  const directives = (headers["cache-control"] ?? "")
    .split(",")
    .map((directive) => directive.trim().toLowerCase());

  // `private` too: Quack is a shared cache, one document serving every User.
  if (directives.some((directive) => ["no-store", "no-cache", "private"].includes(directive))) {
    return Duration.zero;
  }

  const lifetime =
    secondsIn(directives, "s-maxage") ??
    secondsIn(directives, "max-age") ??
    secondsUntilExpires(headers, nowMillis);

  const remaining = lifetime - (Number(age) || 0);

  if (remaining <= 0) return Duration.zero;

  return Duration.min(Duration.seconds(remaining), longestFreshness);
}

// A failed fetch is not kept: the next request fetches again.
function timeToLiveOf(exit: Exit.Exit<FetchedDocument, unknown>): Duration.Duration {
  if (Exit.isFailure(exit)) return Duration.zero;

  return exit.value.freshness;
}

function bodyOf(
  response: HttpClientResponse.HttpClientResponse,
): Effect.Effect<Uint8Array<ArrayBuffer>, AiClientDocumentUnavailable> {
  return Stream.runFoldEffect(
    response.stream,
    () => new Uint8Array(0),
    (body, chunk) => {
      if (body.length + chunk.length > maxBytes) {
        return Effect.fail(unavailable(`it is larger than ${maxBytes} bytes`));
      }

      return Effect.succeed(new Uint8Array([...body, ...chunk]));
    },
  ).pipe(
    Effect.mapError((failure) => {
      if (failure._tag === "AiClientDocumentUnavailable") return failure;

      return unavailable("its body could not be read");
    }),
  );
}

/**
 * Fetches documents through the `HttpClient` it is given, which must follow no redirect and refuse
 * the addresses of Quack's own network (`AiClientHttpClient`). Only successes are cached, as long as
 * the document's server says. Answers with the JSON as fetched: what it holds is checked by
 * `checkAuthorizationRequest`.
 */
export const makeAiClientDocuments = Effect.gen(function* makeAiClientDocuments() {
  const client = yield* HttpClient.HttpClient;

  const fetchDocument = Effect.fnUntraced(
    function* fetchDocument(url: string) {
      const response = yield* client
        .execute(HttpClientRequest.get(url).pipe(HttpClientRequest.acceptJson))
        .pipe(Effect.mapError(() => unavailable("the request failed")));

      if (response.status !== 200) {
        return yield* Effect.fail(unavailable(`it answered ${response.status}`));
      }

      if (Number(response.headers["content-length"] ?? 0) > maxBytes) {
        return yield* Effect.fail(unavailable(`it is larger than ${maxBytes} bytes`));
      }

      const body = new TextDecoder().decode(yield* bodyOf(response));

      const document = yield* Schema.decodeEffect(Schema.fromJsonString(Schema.Json))(body).pipe(
        Effect.mapError(() => unavailable("it is not JSON")),
      );

      return { document, freshness: freshnessOf(response, yield* Clock.currentTimeMillis) };
    },
    Effect.timeoutOrElse({
      duration: fetchTimeout,
      orElse: () => Effect.fail(unavailable("it did not answer in time")),
    }),
  );

  const cache = yield* Cache.makeWith(fetchDocument, {
    capacity: cachedDocuments,
    timeToLive: timeToLiveOf,
  });

  return {
    /** The document while it is still fresh from an earlier fetch, without fetching it. */
    cached: (url: Readonly<URL>): Effect.Effect<Option.Option<Schema.Json>> =>
      Effect.map(
        Cache.getSuccess(cache, url.href),
        Option.map(({ document }: FetchedDocument) => document),
      ),
    fetch: (url: Readonly<URL>): Effect.Effect<Schema.Json, AiClientDocumentUnavailable> =>
      Effect.map(Cache.get(cache, url.href), ({ document }: FetchedDocument) => document),
  };
});

export type { AiClientDocumentUnavailable };
