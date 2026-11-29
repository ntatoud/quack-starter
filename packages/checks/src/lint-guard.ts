import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import Path from "node:path";

import { parseJsonc, recordOf } from "#/jsonc.ts";
import type { Json, JsonRecord } from "#/jsonc.ts";
import { above, BASELINE, countsOf } from "#/lint-ratchet.ts";
import type { Counts } from "#/lint-ratchet.ts";
import { fallowLoosenings, lintLoosenings } from "#/loosenings.ts";
import { addedSuppressions } from "#/suppressions.ts";

// Rules are code: a change to one can loosen it as surely as a change to its options. A new rule or file passes. The
// hooks run the checks before a push.
const GUARDED =
  /^(?:packages\/(?:oxlint-plugin|checks)\/src\/(?!index\.ts$)(?!.*\.test\.ts$)|\.vite-hooks\/)/u;

// The plugin's index registers its rules: adding one passes, a line gone may unregister one.
const REGISTRY = "packages/oxlint-plugin/src/index.ts";

// The root scripts that run the checks: a change can skip one.
const CHECK_SCRIPTS = ["check", "lint", "lint-guard", "fallow", "test", "typecheck", "fmt:check"];

function git(root: string, ...args: readonly string[]): string {
  return execFileSync("git", args, { cwd: root, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
}

function atBase(root: string, base: string, file: string): string | null {
  try {
    return git(root, "show", `${base}:${file}`);
  } catch {
    return null;
  }
}

function read(root: string, file: string): string {
  return readFileSync(Path.join(root, file), "utf8");
}

function readIfAny(root: string, file: string): string | null {
  if (!existsSync(Path.join(root, file))) return null;

  return read(root, file);
}

// A file missing at the base is judged as empty.
function jsonOf(source: string | null): Json {
  if (source === null) return {};

  return parseJsonc(source);
}

function changed(before: Json | undefined, after: Json | undefined): boolean {
  return JSON.stringify(before) !== JSON.stringify(after);
}

interface LintConfig {
  readonly lint: Json;
  readonly staged: Json;
}

/** The `lint` and `staged` blocks of a vite.config.ts, imported as the linter would import it. */
function lintConfigOf(root: string, source: string | null): LintConfig {
  if (source === null) return { lint: {}, staged: {} };

  // Inside the repo, so the config's imports resolve from its node_modules; Node strips no types under node_modules.
  const folder = mkdtempSync(Path.join(root, ".lint-guard-"));
  const file = Path.join(folder, "vite.config.ts");

  try {
    writeFileSync(file, source);

    const exported: unknown = createRequire(import.meta.url)(file);
    // A vite.config.ts exports its config as default; the guard reads only its plain data, which JSON keeps.
    const { default: config } = recordOf(parseJsonc(JSON.stringify(exported)));
    const { lint, staged } = recordOf(config);

    return { lint: lint ?? {}, staged: staged ?? {} };
  } finally {
    rmSync(folder, { force: true, recursive: true });
  }
}

const TRAILER = "Lint-approved-by";

/**
 * The Lint-approved-by value of the newest commit since the base that changes the file, so a later change asks again.
 * Merges approve nothing, and a change not yet committed is not approved.
 */
function approvalOf(root: string, base: string, file: string): string | undefined {
  if (git(root, "status", "--porcelain", "--", file).trim() !== "") return undefined;

  const value = git(
    root,
    "log",
    "-1",
    "--no-merges",
    `--format=%(trailers:key=${TRAILER},valueonly)`,
    `${base}..HEAD`,
    "--",
    file,
  ).trim();

  if (value === "") return undefined;

  return value;
}

// A baseline that is no object of counts is the ratchet's to refuse; the guard judges it as empty.
function baselineOf(source: string | null): Counts {
  return countsOf(jsonOf(source)) ?? {};
}

function scriptsOf(source: string | null): JsonRecord {
  const { scripts } = recordOf(jsonOf(source));

  return recordOf(scripts);
}

function changeOf(status: string | undefined): string {
  if (status === "D") return "deleted";

  return "changed";
}

export interface Finding {
  readonly file: string;
  readonly details: readonly string[];
  readonly approvedBy: string | undefined;
}

/**
 * What the working tree changes since its merge base with `against` and needs a human's approval for: a looser lint
 * or fallow config, an entry added to or grown in the lint baseline, an added suppression, a changed rule. Each is approved by a commit that changes its file and
 * carries the trailer `Lint-approved-by: <who, and where>`.
 */
export function findings(root: string, against: string): readonly Finding[] {
  const base = git(root, "merge-base", against, "HEAD").trim();

  const priorConfig = lintConfigOf(root, atBase(root, base, "vite.config.ts"));
  const config = lintConfigOf(root, read(root, "vite.config.ts"));

  const lint = [...lintLoosenings(priorConfig.lint, config.lint)];

  if (changed(priorConfig.staged, config.staged)) {
    lint.push("staged: the pre-commit hook's commands changed");
  }

  const priorScripts = scriptsOf(atBase(root, base, "package.json"));
  const scripts = scriptsOf(read(root, "package.json"));

  const scriptChanges = CHECK_SCRIPTS.flatMap((name) => {
    if (!changed(priorScripts[name], scripts[name])) return [];

    return [
      `scripts.${name}: ${JSON.stringify(priorScripts[name])} → ${JSON.stringify(scripts[name])}`,
    ];
  });

  const unregistered = git(
    root,
    "diff",
    "--unified=0",
    "--no-prefix",
    "--no-color",
    base,
    "--",
    REGISTRY,
  )
    .split("\n")
    .filter((row) => row.startsWith("-") && !row.startsWith("--- "))
    .map((row) => `removes: ${row.slice(1).trim()}`);

  const priorBaseline = baselineOf(atBase(root, base, BASELINE));

  // An entry added or grown lets more errors pass: a lowered or removed one tightens. A deleted baseline fails the
  // ratchet itself.
  const baselineGrowth = above(baselineOf(readIfAny(root, BASELINE)), priorBaseline).map(
    ([key, count]) => `${key}: ${priorBaseline[key] ?? 0} → ${count}`,
  );

  const fallow = fallowLoosenings(
    jsonOf(atBase(root, base, ".fallowrc.jsonc")),
    parseJsonc(read(root, ".fallowrc.jsonc")),
  );

  const suppressions = Map.groupBy(
    addedSuppressions(
      git(root, "diff", "--unified=0", "--no-prefix", "--no-color", "--no-ext-diff", base),
    ),
    (suppression) => suppression.file,
  );

  const rules = git(root, "diff", "--name-status", "--no-renames", base)
    .split("\n")
    .map((row) => row.split("\t"))
    .filter(([status, file]) => status !== "A" && file !== undefined && GUARDED.test(file))
    .map(([status, file = ""]) => [file, changeOf(status)] as const);

  const byFile = new Map<string, string[]>();

  function add(file: string, details: readonly string[]): void {
    if (details.length > 0) byFile.set(file, [...(byFile.get(file) ?? []), ...details]);
  }

  add("vite.config.ts", lint);
  add(".fallowrc.jsonc", fallow);
  add("package.json", scriptChanges);
  add(REGISTRY, unregistered);
  add(BASELINE, baselineGrowth);

  for (const [file, added] of suppressions) {
    add(
      file,
      added.map((suppression) => `${suppression.line}: ${suppression.text}`),
    );
  }

  for (const [file, change] of rules) add(file, [`a rule, the guard or a hook, ${change}`]);

  return [...byFile].map(([file, details]) => ({
    approvedBy: approvalOf(root, base, file),
    details,
    file,
  }));
}

export { TRAILER };
