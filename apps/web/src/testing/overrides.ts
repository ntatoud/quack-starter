import type { ApiHandler } from "#/testing/render-app.tsx";

/** How a test answers some endpoints of a fake API its own way, each until it is restored. */
interface Overrides<Endpoint extends string> {
  /** The handler a test gave `endpoint`, `undefined` while it answers as usual. */
  readonly answerOf: (endpoint: Endpoint) => ApiHandler | undefined;
  readonly override: (endpoint: Endpoint, answerWith: ApiHandler) => void;
  readonly restore: (endpoint: Endpoint) => void;
}

/** The answer of an API that failed, as a server error. */
function failed(): Response {
  return new Response(null, { status: 500 });
}

function createOverrides<Endpoint extends string>(): Overrides<Endpoint> {
  const handlers = new Map<Endpoint, ApiHandler>();

  return {
    answerOf: (endpoint) => handlers.get(endpoint),
    override: (endpoint, answerWith) => {
      handlers.set(endpoint, answerWith);
    },
    restore: (endpoint) => {
      handlers.delete(endpoint);
    },
  };
}

export { createOverrides, failed };

export type { Overrides };
