import { execFileSync } from "node:child_process";
import * as Fs from "node:fs";
import * as Os from "node:os";
import * as Path from "node:path";

import { afterEach, describe, expect, it } from "vite-plus/test";

import { findings } from "#/lint-guard.ts";

const roots: Array<string> = [];

afterEach(() => {
  for (const root of roots.splice(0)) Fs.rmSync(root, { recursive: true, force: true });
});

// A config with no import, so it loads from a repo that has no node_modules.
const viteConfig = (rules: Readonly<Record<string, string>>) =>
  `export default { lint: { rules: ${JSON.stringify(rules)} }, staged: { "*": ["vp lint"] } };\n`;

const BASE = {
  "vite.config.ts": viteConfig({ "eslint/no-console": "error" }),
  ".fallowrc.jsonc": `{ "rules": { "unused-files": "error" } }\n`,
  "package.json": `{ "scripts": { "check": "node check.ts", "dev": "vp dev" } }\n`,
  "packages/oxlint-plugin/src/index.ts": `export const rules = {\n  a: 1,\n  b: 2,\n};\n`,
  "packages/oxlint-plugin/src/rules/a.ts": `export default 1;\n`,
  "src/app.ts": `export const x = 1;\n`,
  "lint-baseline.json": `{ "src/app.ts eslint(no-console)": 2, "src/old.ts eslint(no-console)": 1 }\n`,
};

/** A repo on `main` with the base files, then on a branch of its own. */
const repo = () => {
  const root = Fs.mkdtempSync(Path.join(Os.tmpdir(), "lint-guard-test-"));

  roots.push(root);

  const git = (...args: ReadonlyArray<string>) =>
    execFileSync("git", args, { cwd: root, encoding: "utf8" });

  const write = (files: Readonly<Record<string, string>>) => {
    for (const [file, text] of Object.entries(files)) {
      Fs.mkdirSync(Path.dirname(Path.join(root, file)), { recursive: true });
      Fs.writeFileSync(Path.join(root, file), text);
    }
  };

  const commit = (message: string) => {
    git("add", "-A");
    git(
      "-c",
      "user.name=t",
      "-c",
      "user.email=t@example.com",
      "commit",
      "-q",
      "--no-verify",
      "-m",
      message,
    );
  };

  git("init", "-q", "-b", "main");
  write(BASE);
  commit("base");
  git("checkout", "-q", "-b", "feature");

  return { root, write, commit };
};

const summary = async (root: string) => {
  const found = await findings(root, "main");

  return found.map(({ file, details, approvedBy }) => ({ file, details, approvedBy }));
};

describe("findings()", () => {
  it("finds nothing on a branch that changes no check", async () => {
    const { root, write, commit } = repo();

    write({
      "src/app.ts": `export const x = 2;\n`,
      "package.json": BASE["package.json"].replace("vp dev", "vp"),
    });
    commit("work");

    await expect(summary(root)).resolves.toEqual([]);
  });

  it("finds a looser config, an added suppression, a changed rule, an unregistered rule and a check script", async () => {
    const { root, write, commit } = repo();

    write({
      "vite.config.ts": viteConfig({ "eslint/no-console": "off" }),
      ".fallowrc.jsonc": `{ "rules": { "unused-files": "warn" } }\n`,
      "package.json": `{ "scripts": { "check": "true", "dev": "vp dev" } }\n`,
      "packages/oxlint-plugin/src/index.ts": `export const rules = {\n  a: 1,\n};\n`,
      "packages/oxlint-plugin/src/rules/a.ts": `export default 2;\n`,
      "src/app.ts": `// oxlint-disable-next-line no-console -- debug\nexport const x = 1;\n`,
    });
    commit("loosen");

    await expect(summary(root)).resolves.toEqual([
      {
        file: "vite.config.ts",
        details: ['lint.rules.eslint/no-console: "error" → "off"'],
        approvedBy: undefined,
      },
      {
        file: ".fallowrc.jsonc",
        details: ['fallow.rules.unused-files: "error" → "warn"'],
        approvedBy: undefined,
      },
      {
        file: "package.json",
        details: ['scripts.check: "node check.ts" → "true"'],
        approvedBy: undefined,
      },
      {
        file: "packages/oxlint-plugin/src/index.ts",
        details: ["removes: b: 2,"],
        approvedBy: undefined,
      },
      {
        file: "src/app.ts",
        details: ["1: // oxlint-disable-next-line no-console -- debug"],
        approvedBy: undefined,
      },
      {
        file: "packages/oxlint-plugin/src/rules/a.ts",
        details: ["a rule, the guard or a hook, changed"],
        approvedBy: undefined,
      },
    ]);
  });

  it("finds a change to the pre-commit hook's commands", async () => {
    const { root, write, commit } = repo();

    write({ "vite.config.ts": BASE["vite.config.ts"].replace(`["vp lint"]`, "[]") });
    commit("no hook");

    const found = await summary(root);

    expect(found.map(({ details }) => details)).toEqual([
      ["staged: the pre-commit hook's commands changed"],
    ]);
  });

  it("takes the approval of the newest commit that changes the file", async () => {
    const { root, write, commit } = repo();

    write({ "vite.config.ts": viteConfig({ "eslint/no-console": "warn" }) });
    commit("loosen\n\nLint-approved-by: Ada (PR #1)");

    const approved = await summary(root);

    expect(approved.map(({ approvedBy }) => approvedBy)).toEqual(["Ada (PR #1)"]);

    write({ "vite.config.ts": viteConfig({ "eslint/no-console": "off" }) });
    commit("loosen more");

    const loosenedMore = await summary(root);

    expect(loosenedMore.map(({ approvedBy }) => approvedBy)).toEqual([undefined]);
  });

  it("approves no change still uncommitted", async () => {
    const { root, write, commit } = repo();

    write({ "vite.config.ts": viteConfig({ "eslint/no-console": "warn" }) });
    commit("loosen\n\nLint-approved-by: Ada (PR #1)");
    write({ "vite.config.ts": viteConfig({ "eslint/no-console": "off" }) });

    const uncommitted = await summary(root);

    expect(uncommitted.map(({ approvedBy }) => approvedBy)).toEqual([undefined]);
  });

  it("lets a new rule pass, registered and all", async () => {
    const { root, write, commit } = repo();

    write({
      "packages/oxlint-plugin/src/index.ts": `export const rules = {\n  a: 1,\n  b: 2,\n  c: 3,\n};\n`,
      "packages/oxlint-plugin/src/rules/c.ts": `export default 3;\n`,
    });
    commit("rule c");

    await expect(summary(root)).resolves.toEqual([]);
  });

  it("refuses an entry added to or grown in the lint baseline, and lets one removed or lowered pass", async () => {
    const { root, write, commit } = repo();

    write({
      "lint-baseline.json": `{ "src/app.ts eslint(no-console)": 3, "src/new.ts eslint(no-debugger)": 1 }\n`,
    });
    commit("more errors");

    await expect(summary(root)).resolves.toEqual([
      {
        file: "lint-baseline.json",
        details: ["src/app.ts eslint(no-console): 2 → 3", "src/new.ts eslint(no-debugger): 0 → 1"],
        approvedBy: undefined,
      },
    ]);

    write({ "lint-baseline.json": `{ "src/app.ts eslint(no-console)": 1 }\n` });
    commit("fewer errors");

    await expect(summary(root)).resolves.toEqual([]);
  });
});
