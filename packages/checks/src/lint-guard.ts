import { execFileSync } from "node:child_process";
import * as Fs from "node:fs";
import * as Path from "node:path";
import { pathToFileURL } from "node:url";

import { type Json, parseJsonc } from "#/jsonc.ts";
import { fallowLoosenings, lintLoosenings } from "#/loosenings.ts";
import { addedSuppressions } from "#/suppressions.ts";

export const TRAILER = "Lint-approved-by";

export interface Finding {
  readonly file: string;
  readonly details: ReadonlyArray<string>;
  readonly approvedBy: string | undefined;
}

// Rules are code: a change to one can loosen it as surely as a change to its options. A new rule or file passes.
const GUARDED = /^packages\/(?:oxlint-plugin|checks)\/src\/(?!index\.ts$)(?!.*\.test\.ts$)/;

const git = (root: string, ...args: ReadonlyArray<string>) =>
  execFileSync("git", args, { cwd: root, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });

const atBase = (root: string, base: string, file: string) => {
  try {
    return git(root, "show", `${base}:${file}`);
  } catch {
    return undefined;
  }
};

/** The `lint` block of a vite.config.ts, imported as the linter would import it. */
const lintConfigOf = async (root: string, source: string | undefined): Promise<Json> => {
  if (source === undefined) return {};

  // Inside the repo, so the config's imports resolve from its node_modules; Node strips no types under node_modules.
  const folder = Fs.mkdtempSync(Path.join(root, ".lint-guard-"));
  const file = Path.join(folder, "vite.config.ts");

  try {
    Fs.writeFileSync(file, source);
    // A vite.config.ts exports its config as default; the guard reads only its plain data.
    const config = (await import(pathToFileURL(file).href)) as { default?: { lint?: Json } };

    return config.default?.lint ?? {};
  } finally {
    Fs.rmSync(folder, { recursive: true, force: true });
  }
};

/** The Lint-approved-by values of the commits since the base that change the file; merges approve nothing. */
const approvalOf = (root: string, base: string, file: string) =>
  git(
    root,
    "log",
    "--no-merges",
    `--format=%(trailers:key=${TRAILER},valueonly)`,
    `${base}..HEAD`,
    "--",
    file,
  )
    .split("\n")
    .map((value) => value.trim())
    .find((value) => value !== "");

/**
 * What the working tree changes since its merge base with `against` and needs a human's approval for: a looser lint
 * or fallow config, an added suppression, a changed rule. Each is approved by a commit that changes its file and
 * carries the trailer `Lint-approved-by: <who, and where>`.
 */
export const findings = async (root: string, against: string): Promise<ReadonlyArray<Finding>> => {
  const base = git(root, "merge-base", against, "HEAD").trim();
  const read = (file: string) => Fs.readFileSync(Path.join(root, file), "utf8");

  const lint = lintLoosenings(
    await lintConfigOf(root, atBase(root, base, "vite.config.ts")),
    await lintConfigOf(root, read("vite.config.ts")),
  );

  const fallowBase = atBase(root, base, ".fallowrc.jsonc");

  const fallow = fallowLoosenings(
    fallowBase === undefined ? {} : parseJsonc(fallowBase),
    parseJsonc(read(".fallowrc.jsonc")),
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
    .map(([status, file = ""]) => [file, status === "D" ? "deleted" : "changed"] as const);

  const byFile = new Map<string, Array<string>>();

  const add = (file: string, details: ReadonlyArray<string>) => {
    if (details.length > 0) byFile.set(file, [...(byFile.get(file) ?? []), ...details]);
  };

  add("vite.config.ts", lint);
  add(".fallowrc.jsonc", fallow);

  for (const [file, added] of suppressions) {
    add(
      file,
      added.map((suppression) => `${suppression.line}: ${suppression.text}`),
    );
  }

  for (const [file, change] of rules) add(file, [`a rule or the guard, ${change}`]);

  return [...byFile].map(([file, details]) => ({
    file,
    details,
    approvedBy: approvalOf(root, base, file),
  }));
};
