import { Config, Effect } from "effect";

const defaultApiUrl = new URL("http://localhost:3001");

const ServerEnv = Config.all({
  API_URL: Config.URL("API_URL").pipe(Config.withDefault(defaultApiUrl)),
});

export const serverEnv = Effect.runSync(ServerEnv);
