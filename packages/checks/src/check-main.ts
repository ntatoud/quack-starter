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
  console.log(`\n▶ ${name}`);

  return spawnSync(command, args, { stdio: "inherit" }).status === 0 ? [] : [name];
});

console.log(failed.length === 0 ? "\nRESULT: PASS" : `\nRESULT: FAIL (${failed.join(", ")})`);

process.exitCode = failed.length === 0 ? 0 : 1;
