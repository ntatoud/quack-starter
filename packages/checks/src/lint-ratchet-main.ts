import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import Path from "node:path";
import { parseArgs } from "node:util";

import { isArray, isString, parseJsonc, recordOf } from "#/jsonc.ts";
import type { Json } from "#/jsonc.ts";
import { BASELINE, countsOf, ratchet, tally } from "#/lint-ratchet.ts";

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { write: { default: false, type: "boolean" } },
});

function fail(message: string): never {
  process.stderr.write(`${message}\n`);
  process.exit(1);
}

function stringOf(value: Json | undefined): string | undefined {
  if (isString(value)) return value;

  return undefined;
}

function result(failures: readonly string[]): string {
  if (failures.length === 0) return "RESULT: PASS";

  return `RESULT: FAIL (${failures.length})`;
}

if (values.write && positionals.length > 0) fail("--write lints the whole repo: give it no files.");

const root = execFileSync("git", ["rev-parse", "--show-toplevel"], { encoding: "utf8" }).trim();

// The staged hook gives absolute paths; oxlint names files from the root.
const files = positionals.map((file) => Path.relative(root, Path.resolve(file)));

// The staged hook gives every staged file, code or not.
const lint = spawnSync(
  "vp",
  ["lint", "--format", "json", "--no-error-on-unmatched-pattern", ...files],
  { cwd: root, encoding: "utf8", maxBuffer: 256 * 1024 * 1024 },
);

// `vp` prints its banner on stdout, before oxlint's report.
const report = lint.stdout.slice(lint.stdout.indexOf("{"));

const diagnostics = ((): Json | undefined => {
  try {
    const { diagnostics: parsed } = recordOf(parseJsonc(report));

    return parsed;
  } catch {
    return null;
  }
})();

if (!isArray(diagnostics)) {
  fail(`vp lint gave no report:\n${lint.stdout}${lint.stderr}`);
}

const current = tally(
  diagnostics.map((diagnostic) => {
    const { filename, code } = recordOf(diagnostic);

    return {
      code: stringOf(code),
      filename: stringOf(filename) ?? "",
    };
  }),
);

const baselinePath = Path.join(root, BASELINE);

if (values.write) {
  writeFileSync(baselinePath, `${JSON.stringify(current, null, 2)}\n`);
  process.stdout.write(`${BASELINE}: ${Object.keys(current).length} entries.\n`);
  process.exit(0);
}

if (!existsSync(baselinePath)) fail(`${BASELINE} is missing: restore it from git.`);

const baseline =
  countsOf(parseJsonc(readFileSync(baselinePath, "utf8"))) ??
  fail(`${BASELINE} is not an object of counts above 0.`);

const failures = ratchet({ baseline, current, ...(files.length > 0 && { files }) });

for (const failure of failures) process.stderr.write(`${failure}\n`);

process.stdout.write(`${result(failures)}\n`);

process.exitCode = Number(failures.length > 0);
