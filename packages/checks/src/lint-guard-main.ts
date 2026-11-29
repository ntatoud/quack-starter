import { execFileSync } from "node:child_process";
import { parseArgs } from "node:util";

import { findings, TRAILER } from "#/lint-guard.ts";

const { values } = parseArgs({ options: { base: { default: "origin/main", type: "string" } } });
const root = execFileSync("git", ["rev-parse", "--show-toplevel"], { encoding: "utf8" }).trim();
const found = findings(root, values.base);
const refused = found.filter((finding) => finding.approvedBy === undefined);

function verdict(approvedBy: string | undefined): string {
  if (approvedBy === undefined) return "NOT APPROVED";

  return `approved by ${approvedBy}`;
}

function result(files: readonly string[]): string {
  if (files.length === 0) return "RESULT: PASS";

  return `RESULT: FAIL (${files.join(", ")})`;
}

for (const { file, details, approvedBy } of found) {
  process.stdout.write(`${file}: ${verdict(approvedBy)}\n`);

  for (const detail of details) process.stdout.write(`  ${detail}\n`);
}

if (refused.length > 0) {
  process.stdout.write(
    `\nEach file above loosens the lint, or suppresses it. Change the code instead, or ask a human to approve: a commit that changes the file and carries the trailer \`${TRAILER}: <who approved, and where>\`, which only that human writes.\n`,
  );
}

process.stdout.write(`${result(refused.map((finding) => finding.file))}\n`);

process.exitCode = Number(refused.length > 0);
