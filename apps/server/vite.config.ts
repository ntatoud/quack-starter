import { defineConfig } from "vite-plus";

const { CI = "" } = process.env;

export default defineConfig({
  run: {
    tasks: {
      test: {
        // A task sees only the variables it names. Which server runs the tests does not change their result.
        cache: { untrackedEnv: ["TEST_DATABASE_URL"] },
        command: "vp test run",
      },
    },
  },
  test: {
    allowOnly: CI === "",
    environment: "node",
    // Migrates the template database every test clones: Postgres, from TEST_DATABASE_URL or Docker.
    globalSetup: ["src/modules/testing/lib/global-setup.ts"],
    include: ["src/**/*.test.ts"],
    retry: 0,
    sequence: { shuffle: true },
  },
});
