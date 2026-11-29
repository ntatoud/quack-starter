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

  return spawnSync(command, args, { stdio: "inherit" }).status === 0 ? [] : [name];
});

process.stdout.write(
  `${failed.length === 0 ? "\nRESULT: PASS" : `\nRESULT: FAIL (${failed.join(", ")})`}\n`,
);

process.exitCode = failed.length === 0 ? 0 : 1;
