import { getRequestIP } from "@tanstack/react-start/server";

import { ApiRelayHandler } from "#/lib/api-relay.ts";
import { serverEnv } from "#/env/server.ts";

const handler = new ApiRelayHandler({ url: serverEnv.API_URL });

/** The server handler of a route that relays every request under `prefix` to the API. */
export function relayUnder(prefix: `/${string}`) {
  return async ({ request }: { readonly request: Request }): Promise<Response> => {
    const { response } = await handler.handle(request, {
      context: { clientIp: getRequestIP() },
      prefix,
    });

    return response ?? new Response("Not Found", { status: 404 });
  };
}
