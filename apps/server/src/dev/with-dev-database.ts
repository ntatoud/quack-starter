import { Effect } from "effect";

import { devDatabaseUrlOrDie } from "#/dev/dev-database.ts";
import { environment } from "#/dev/environment.ts";
import { runWithEnv } from "#/dev/run-with-env.ts";

const argv = process.argv.slice(2);
const seed = argv[0] === "--seed";

if (seed) argv.shift();

runWithEnv(
  "with-dev-database.ts [--seed] <command> [...args]",
  argv,
  environment(["DATABASE_URL", "DEV_DATABASE", "PORTLESS"]).pipe(
    Effect.flatMap((env) => devDatabaseUrlOrDie(env, { seed })),
    Effect.map((url) => ({ DATABASE_URL: url })),
  ),
);
