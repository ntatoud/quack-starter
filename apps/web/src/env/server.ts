import { Config, Effect } from "effect";

const ServerEnv = Config.all({
  API_URL: Config.URL("API_URL").pipe(Config.withDefault(new URL("http://localhost:3001"))),
});

export const serverEnv = Effect.runSync(ServerEnv);
