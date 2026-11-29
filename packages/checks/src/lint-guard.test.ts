import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import Path from "node:path";

import { describe, expect, it, onTestFinished, vi } from "vite-plus/test";

import { findings } from "#/lint-guard.ts";
import type { Finding } from "#/lint-guard.ts";

vi.setConfig({ testTimeout: 5000 });

// A config with no import, so it loads from a repo that has no node_modules.
function viteConfig(rules: Readonly<Record<string, string>>): string {
  return `export default { lint: { rules: ${JSON.stringify(rules)} }, staged: { "*": ["vp lint"] } };\n`;
}

const BASE = {
  ".fallowrc.jsonc": `{ "rules": { "unused-files": "error" } }\n`,
  "lint-baseline.json": `{ "src/app.ts eslint(no-console)": 2, "src/old.ts eslint(no-console)": 1 }\n`,
  "package.json": `{ "scripts": { "check": "node check.ts", "dev": "vp dev" } }\n`,
  "packages/oxlint-plugin/src/index.ts": `export const rules = {\n  a: 1,\n  b: 2,\n};\n`,
  "packages/oxlint-plugin/src/rules/a.ts": `export default 1;\n`,
  "src/app.ts": `export const x = 1;\n`,
  "vite.config.ts": viteConfig({ "eslint/no-console": "error" }),
};

interface Repo {
  readonly commit: (message: string) => void;
  readonly root: string;
  readonly write: (files: Readonly<Record<string, string>>) => void;
}

/** A repo on `main` with the base files, then on a branch of its own. */
function repo(): Repo {
  const root = mkdtempSync(Path.join(tmpdir(), "lint-guard-test-"));

  onTestFinished(() => {
    rmSync(root, { force: true, recursive: true });
  });

  function git(...args: readonly string[]): string {
    return execFileSync("git", args, { cwd: root, encoding: "utf8" });
  }

  function write(files: Readonly<Record<string, string>>): void {
    for (const [file, text] of Object.entries(files)) {
      mkdirSync(Path.dirname(Path.join(root, file)), { recursive: true });
      writeFileSync(Path.join(root, file), text);
    }
  }

  function commit(message: string): void {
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
  }

  git("init", "-q", "-b", "main");
  write(BASE);
  commit("base");
  git("checkout", "-q", "-b", "feature");

  return { commit, root, write };
}

function summary(root: string): Finding[] {
  const found = findings(root, "main");

  return found.map(({ file, details, approvedBy }) => ({ approvedBy, details, file }));
}

describe("findings()", () => {
  it("finds nothing on a branch that changes no check", () => {
    expect.hasAssertions();

    const { root, write, commit } = repo();

    write({
      "package.json": BASE["package.json"].replace("vp dev", "vp"),
      "src/app.ts": `export const x = 2;\n`,
    });
    commit("work");

    expect(summary(root)).toStrictEqual([]);
  });

  it("finds a looser config, an added suppression, a changed rule, an unregistered rule and a check script", () => {
    expect.hasAssertions();

    const { root, write, commit } = repo();

    write({
      ".fallowrc.jsonc": `{ "rules": { "unused-files": "warn" } }\n`,
      "package.json": `{ "scripts": { "check": "true", "dev": "vp dev" } }\n`,
      "packages/oxlint-plugin/src/index.ts": `export const rules = {\n  a: 1,\n};\n`,
      "packages/oxlint-plugin/src/rules/a.ts": `export default 2;\n`,
      "src/app.ts": `// oxlint-disable-next-line no-console -- debug\nexport const x = 1;\n`,
      "vite.config.ts": viteConfig({ "eslint/no-console": "off" }),
    });
    commit("loosen");

    expect(summary(root)).toStrictEqual([
      {
        approvedBy: undefined,
        details: ['lint.rules.eslint/no-console: "error" → "off"'],
        file: "vite.config.ts",
      },
      {
        approvedBy: undefined,
        details: ['fallow.rules.unused-files: "error" → "warn"'],
        file: ".fallowrc.jsonc",
      },
      {
        approvedBy: undefined,
        details: ['scripts.check: "node check.ts" → "true"'],
        file: "package.json",
      },
      {
        approvedBy: undefined,
        details: ["removes: b: 2,"],
        file: "packages/oxlint-plugin/src/index.ts",
      },
      {
        approvedBy: undefined,
        details: ["1: // oxlint-disable-next-line no-console -- debug"],
        file: "src/app.ts",
      },
      {
        approvedBy: undefined,
        details: ["a rule, the guard or a hook, changed"],
        file: "packages/oxlint-plugin/src/rules/a.ts",
      },
    ]);
  });

  it("finds a change to the pre-commit hook's commands", () => {
    expect.hasAssertions();

    const { root, write, commit } = repo();

    write({ "vite.config.ts": BASE["vite.config.ts"].replace(`["vp lint"]`, "[]") });
    commit("no hook");

    const found = summary(root);

    expect(found.map(({ details }) => details)).toStrictEqual([
      ["staged: the pre-commit hook's commands changed"],
    ]);
  });

  it("takes the approval of the newest commit that changes the file", () => {
    expect.hasAssertions();

    const { root, write, commit } = repo();

    write({ "vite.config.ts": viteConfig({ "eslint/no-console": "warn" }) });
    commit("loosen\n\nLint-approved-by: Ada (PR #1)");

    const approved = summary(root);

    expect(approved.map(({ approvedBy }) => approvedBy)).toStrictEqual(["Ada (PR #1)"]);

    write({ "vite.config.ts": viteConfig({ "eslint/no-console": "off" }) });
    commit("loosen more");

    const loosenedMore = summary(root);

    expect(loosenedMore.map(({ approvedBy }) => approvedBy)).toStrictEqual([undefined]);
  });

  it("approves no change still uncommitted", () => {
    expect.hasAssertions();

    const { root, write, commit } = repo();

    write({ "vite.config.ts": viteConfig({ "eslint/no-console": "warn" }) });
    commit("loosen\n\nLint-approved-by: Ada (PR #1)");
    write({ "vite.config.ts": viteConfig({ "eslint/no-console": "off" }) });

    const uncommitted = summary(root);

    expect(uncommitted.map(({ approvedBy }) => approvedBy)).toStrictEqual([undefined]);
  });

  it("lets a new rule pass, registered and all", () => {
    expect.hasAssertions();

    const { root, write, commit } = repo();

    write({
      "packages/oxlint-plugin/src/index.ts": `export const rules = {\n  a: 1,\n  b: 2,\n  c: 3,\n};\n`,
      "packages/oxlint-plugin/src/rules/c.ts": `export default 3;\n`,
    });
    commit("rule c");

    expect(summary(root)).toStrictEqual([]);
  });

  it("refuses an entry added to or grown in the lint baseline, and lets one removed or lowered pass", () => {
    expect.hasAssertions();

    const { root, write, commit } = repo();

    write({
      "lint-baseline.json": `{ "src/app.ts eslint(no-console)": 3, "src/new.ts eslint(no-debugger)": 1 }\n`,
    });
    commit("more errors");

    expect(summary(root)).toStrictEqual([
      {
        approvedBy: undefined,
        details: ["src/app.ts eslint(no-console): 2 → 3", "src/new.ts eslint(no-debugger): 0 → 1"],
        file: "lint-baseline.json",
      },
    ]);

    write({ "lint-baseline.json": `{ "src/app.ts eslint(no-console)": 1 }\n` });
    commit("fewer errors");

    expect(summary(root)).toStrictEqual([]);
  });
});
