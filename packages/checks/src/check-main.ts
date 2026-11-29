import { spawnSync } from "node:child_process";

// Every step runs, so one run lists every failure; `pnpm test` needs Docker, as `pnpm dev` does.
const STEPS = [
  ["lint-guard", "node", ["packages/checks/src/lint-guard-main.ts"]],
  ["format", "vp", ["check", "--no-lint"]],
  ["lint", "node", ["packages/checks/src/lint-ratchet-main.ts"]],
  ["typecheck", "pnpm", ["typecheck"]],
  ["fallow", "pnpm", ["fallow"]],
  ["test", "pnpm", ["test"]],
] as const;

const failed = STEPS.flatMap(([name, command, args]) => {
  process.stdout.write(`\n▶ ${name}\n`);

  if (spawnSync(command, args, { stdio: "inherit" }).status === 0) return [];

  return [name];
});

function result(failures: readonly string[]): string {
  if (failures.length === 0) return "RESULT: PASS";

  return `RESULT: FAIL (${failures.join(", ")})`;
}

process.stdout.write(`\n${result(failed)}\n`);

process.exitCode = Number(failed.length > 0);
