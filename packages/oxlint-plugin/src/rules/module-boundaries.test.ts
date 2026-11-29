import { RuleTester } from "vite-plus/lint/plugins-dev";
import { describe, it } from "vite-plus/test";

import { moduleBoundaries as rule } from "#/rules/module-boundaries.ts";

const ConfiguredRuleTester = Object.assign(RuleTester, { describe, it });

const src = "/repo/apps/server/src";
const webSrc = "/repo/apps/web/src";

const notesIndex = `${src}/modules/notes/index.ts`;
const notesLib = `${src}/modules/notes/lib/notes.ts`;
const notesTest = `${src}/modules/notes/notes.test.ts`;
const testingModule = `${src}/modules/testing/index.ts`;
const otherModule = `${src}/modules/todos/lib/todos.ts`;
const webRoute = `${webSrc}/routes/notes.tsx`;
const webFeature = `${webSrc}/features/todos/lib/todos-list.tsx`;

function throughIndex(module: string, folder = "modules"): RuleTester.Error {
  return {
    message: `Import another module through its index.ts (#/${folder}/${module}/index.ts), not its internals.`,
  };
}

new ConfiguredRuleTester().run("module-boundaries", rule, {
  invalid: [
    ...[otherModule, `${src}/server.ts`, `${src}/server.test.ts`, notesTest].map((filename) => ({
      code: `import { Users } from "#/modules/users/lib/users.ts";`,
      errors: [throughIndex("users")],
      filename,
    })),
    {
      code: `export { Notes } from "#/modules/notes/lib/notes.ts";`,
      errors: [throughIndex("notes")],
      filename: otherModule,
    },
    {
      code: `export * from "#/modules/notes/lib/notes.ts";`,
      errors: [throughIndex("notes")],
      filename: otherModule,
    },
    // Relative paths are resolved too, so the boundary holds on its own.
    {
      code: `export const load = () => import("../../notes/lib/notes.ts");`,
      errors: [throughIndex("notes")],
      filename: otherModule,
    },
    // Past its index.ts, a module is closed to all, a file at its root included.
    {
      code: `import { NotesSeed } from "#/modules/notes/notes-seed.ts";`,
      errors: [throughIndex("notes")],
      filename: testingModule,
    },
    // The testing module reaches another module's lib/; no other module reaches the testing module's.
    {
      code: `import { aUser } from "#/modules/testing/lib/users.ts";`,
      errors: [throughIndex("testing")],
      filename: notesTest,
    },
    ...[webRoute, webFeature].map((filename) => ({
      code: `import { NotesList } from "#/features/notes/lib/notes-list.tsx";`,
      errors: [throughIndex("notes", "features")],
      filename,
    })),
  ],
  valid: [
    { code: `import { Notes } from "#/modules/notes/lib/notes.ts";`, filename: notesIndex },
    { code: `import { NotesSeed } from "#/modules/notes/lib/notes-seed.ts";`, filename: notesLib },
    { code: `import { Note } from "./note.ts";`, filename: notesLib },
    { code: `import * as Fs from "node:fs";`, filename: notesLib },
    { code: `import { Api } from "@quack/contracts/api";`, filename: notesLib },
    { code: `import { NotesModule } from "#/modules/notes/index.ts";`, filename: notesTest },
    ...[otherModule, `${src}/server.ts`, testingModule, `${src}/server.test.ts`].map(
      (filename) => ({ code: `import { NotesModule } from "#/modules/notes/index.ts";`, filename }),
    ),
    {
      code: `export const load = () => import("#/modules/notes/index.ts");`,
      filename: otherModule,
    },
    { code: `import { Notes } from "#/modules/notes/lib/notes.ts";`, filename: testingModule },
    {
      code: `import { Notes } from "#/modules/notes/lib/notes.ts";`,
      filename: `${src}/modules/testing/lib/users.ts`,
    },
    { code: `import { NotesList } from "#/features/notes/index.ts";`, filename: webRoute },
    { code: `import { NotesList } from "#/features/notes/index";`, filename: webFeature },
    { code: `import { callApi } from "#/lib/api.ts";`, filename: webFeature },
  ],
});
