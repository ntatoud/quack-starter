import { NodeServices } from "@effect/platform-node";
import { assert, describe, it } from "@effect/vitest";
import { Cause, Effect, Layer } from "effect";
import { ChildProcessSpawner, CommandLine } from "effect/process";
import type { ChildProcess } from "effect/process";

import { devDatabaseUrl, devDatabaseUrlOrDie } from "#/dev/dev-database.ts";

function commandLine(command: ChildProcess.Command): string {
  if (command._tag !== "StandardCommand") return "a pipe";

  return CommandLine.display([command.command, ...command.args]);
}

/** A spawner whose commands exit with the code `exitCodeOf` gives, and the command lines it ran. */
interface AnsweringSpawner {
  readonly layer: Layer.Layer<ChildProcessSpawner.ChildProcessSpawner>;
  readonly ran: readonly string[];
}

function spawnerAnswering(exitCodeOf: (commandLine: string) => number): AnsweringSpawner {
  const ran: string[] = [];

  const layer = Layer.succeed(
    ChildProcessSpawner.ChildProcessSpawner,
    ChildProcessSpawner.ChildProcessSpawner.of({
      ...ChildProcessSpawner.make(() => Effect.die("spawned a process")),
      exitCode: (command) =>
        Effect.sync(() => {
          const line = commandLine(command);
          ran.push(line);

          return ChildProcessSpawner.ExitCode(exitCodeOf(line));
        }),
    }),
  );

  return { layer, ran };
}

function composeFails(line: string): number {
  if (line.includes("compose")) return 17;

  return 0;
}

describe("devDatabaseUrl()", () => {
  it.effect("answers a DATABASE_URL set by hand as given, with no Docker", () => {
    const docker = spawnerAnswering(() => 0);

    return Effect.gen(function* answersDATABASEURLSet() {
      const url = yield* devDatabaseUrl(
        { DATABASE_URL: "postgres://me:pw@db.example/mine" },
        { seed: true },
      );

      assert.strictEqual(url, "postgres://me:pw@db.example/mine");
      assert.deepStrictEqual(docker.ran, []);
    }).pipe(Effect.provide(Layer.mergeAll(NodeServices.layer, docker.layer)));
  });

  it.effect("fails with a message to start Docker when Docker does not run", () => {
    const docker = spawnerAnswering(() => 1);

    return Effect.gen(function* failsMessageStartDocker() {
      const error = yield* Effect.flip(devDatabaseUrl({}, { seed: true }));

      assert.deepStrictEqual(error, { _tag: "DockerNotRunning" });

      const death = yield* Effect.flip(Effect.sandbox(devDatabaseUrlOrDie({}, { seed: true })));

      assert.match(Cause.pretty(death), /start Docker/u);
    }).pipe(Effect.provide(Layer.mergeAll(NodeServices.layer, docker.layer)));
  });

  it.effect("fails with the exit code of compose up when Docker runs", () => {
    const docker = spawnerAnswering(composeFails);

    return Effect.gen(function* failsExitCodeCompose() {
      const error = yield* Effect.flip(devDatabaseUrl({}, { seed: true }));

      assert.deepStrictEqual(error, { _tag: "PostgresDidNotStart", exitCode: 17 });

      const death = yield* Effect.flip(Effect.sandbox(devDatabaseUrlOrDie({}, { seed: true })));

      assert.match(Cause.pretty(death), /exit code 17/u);
    }).pipe(Effect.provide(Layer.mergeAll(NodeServices.layer, docker.layer)));
  });

  it.effect("starts the containers through portless, or Docker alone with PORTLESS=0", () => {
    const portless = spawnerAnswering(composeFails);
    const docker = spawnerAnswering(composeFails);

    return Effect.gen(function* startsContainersThroughPortless() {
      yield* Effect.flip(devDatabaseUrl({}, { seed: true })).pipe(Effect.provide(portless.layer));
      yield* Effect.flip(devDatabaseUrl({ PORTLESS: "0" }, { seed: true })).pipe(
        Effect.provide(docker.layer),
      );

      assert.match(portless.ran[0] ?? "", /^portless compose -f .+compose\.yaml up -d --wait$/u);
      assert.match(docker.ran[0] ?? "", /^docker compose -f .+compose\.yaml up -d --wait$/u);
    }).pipe(Effect.provide(NodeServices.layer));
  });
});
