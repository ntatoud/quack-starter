import { execFileSync } from "node:child_process";
import { parseArgs } from "node:util";

import { findings, TRAILER } from "#/lint-guard.ts";

const { values } = parseArgs({ options: { base: { type: "string", default: "origin/main" } } });
const root = execFileSync("git", ["rev-parse", "--show-toplevel"], { encoding: "utf8" }).trim();
const found = await findings(root, values.base);
const refused = found.filter((finding) => finding.approvedBy === undefined);

for (const { file, details, approvedBy } of found) {
  console.log(
    `${file}: ${approvedBy === undefined ? "NOT APPROVED" : `approved by ${approvedBy}`}`,
  );

  for (const detail of details) console.log(`  ${detail}`);
}

if (refused.length > 0) {
  console.log(
    `\nEach file above loosens the lint, or suppresses it. Change the code instead, or ask a human to approve: a commit that changes the file and carries the trailer \`${TRAILER}: <who approved, and where>\`, which only that human writes.`,
  );
}

console.log(
  refused.length === 0
    ? "RESULT: PASS"
    : `RESULT: FAIL (${refused.map((finding) => finding.file).join(", ")})`,
);

process.exitCode = refused.length === 0 ? 0 : 1;
