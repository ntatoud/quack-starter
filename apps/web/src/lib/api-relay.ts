import type { ReadonlyRequest } from "#/lib/readonly-request.ts";

// Headers that describe one connection, not the message: each side of the relay has its own.
const hopByHopHeaders = [
  "connection",
  "keep-alive",
  "te",
  "trailer",
  "transfer-encoding",
  "upgrade",
];

// Not sent to the API. `fetch` sets `host` and `content-length` itself, from the target URL and the body,
// and it refuses to send `expect`: the body is streamed without waiting for a 100 Continue.
const droppedFromRequest = [...hopByHopHeaders, "host", "content-length", "expect"];

async function answerOrNull(send: () => Promise<Response>): Promise<Response | null> {
  try {
    return await send();
  } catch {
    return null;
  }
}

// `fetch` hands an encoded body over decoded, so the headers that describe its encoding no longer hold.
const encodingHeaders = ["content-encoding", "content-length"];

function droppedFromResponse(upstream: Response): readonly string[] {
  if (upstream.headers.has("content-encoding")) return [...hopByHopHeaders, ...encodingHeaders];

  return hopByHopHeaders;
}

function without(source: Headers, names: readonly string[]): Headers {
  // Copying keeps each `Set-Cookie` as its own header.
  const headers = new Headers(source);

  for (const name of names) headers.delete(name);

  return headers;
}

export interface ApiRelayHandlerOptions {
  readonly url: Readonly<URL>;
}

export interface ApiRelayHandleOptions {
  readonly prefix: `/${string}`;
  readonly context: {
    readonly clientIp: string | undefined;
  };
}

export type ApiRelayHandleResult =
  | { readonly matched: true; readonly response: Response }
  | { readonly matched: false; readonly response: undefined };

export class ApiRelayHandler {
  readonly #url: Readonly<URL>;

  public constructor({ url }: ApiRelayHandlerOptions) {
    this.#url = url;
  }

  public async handle(
    request: ReadonlyRequest,
    { prefix, context }: ApiRelayHandleOptions,
  ): Promise<ApiRelayHandleResult> {
    const { pathname, search } = new URL(request.url);

    if (pathname !== prefix && !pathname.startsWith(`${prefix}/`)) {
      return { matched: false, response: undefined };
    }

    const headers = without(request.headers, droppedFromRequest);

    if (context.clientIp === undefined) headers.delete("x-forwarded-for");
    else headers.set("x-forwarded-for", context.clientIp);

    // `duplex` is required by `fetch` to send a body as a stream; the DOM types do not have it yet.
    const init: RequestInit & { duplex: "half" } = {
      body: request.body,
      duplex: "half",
      headers,
      method: request.method,
      // A redirect is for the browser to follow.
      redirect: "manual",
      signal: request.signal,
    };

    const upstream = await answerOrNull(async () => {
      const response = await fetch(new URL(pathname + search, this.#url), init);

      return response;
    });

    if (upstream === null) {
      return { matched: true, response: new Response("The API did not answer.", { status: 502 }) };
    }

    return {
      matched: true,
      response: new Response(upstream.body, {
        headers: without(upstream.headers, droppedFromResponse(upstream)),
        status: upstream.status,
        statusText: upstream.statusText,
      }),
    };
  }
}
