import { Effect } from "effect";
import { HttpServerRequest } from "effect/http";

/** Trusted as is: the server is reached through the relay only, which replaces what the client sent. */
export const clientIp = HttpServerRequest.HttpServerRequest.pipe(
  Effect.map((request) => {
    const ip = request.headers["x-forwarded-for"]?.trim() ?? "";

    if (ip === "") {
      return "unknown";
    }

    return ip;
  }),
);
