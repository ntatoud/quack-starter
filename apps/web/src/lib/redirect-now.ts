import { redirect } from "@tanstack/react-router";
import type { RegisteredRouter } from "@tanstack/react-router";

import type { FileRouteTypes } from "#/routeTree.gen.ts";

/**
 * Leaves the route for `options`. `redirect` throws only with `throw: true`, and is then typed as if it returned,
 * so the code after it would lose what it narrowed: this one is typed `never`, which a function declaration alone
 * lets TypeScript narrow by. Paths come from the generated route list, not the registered router: a route's own
 * `beforeLoad` would make that type refer to itself.
 */
export function redirectNow(options: {
  readonly to?: FileRouteTypes["to"];
  readonly href?: string;
  readonly search?: Readonly<Record<string, string>>;
}): never {
  redirect<RegisteredRouter, string>({ ...options, throw: true });

  throw new Error("redirect did not throw");
}
