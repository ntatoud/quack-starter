import { dirname, join } from "node:path/posix";

import { defineRule } from "vite-plus/lint/plugins";

import { forEachImport, isRelative } from "#/imports.ts";

/** The server's modules and the web app's features: both are modules. */
type Area = "modules" | "features";

interface Location {
  readonly area: Area;
  readonly module: string;
  readonly rest: string;
}

const srcOf = (path: string) => {
  const { src } = /^(?<src>.*\/src)\//u.exec(path)?.groups ?? {};

  return src;
};

const locate = (path: string): Location | undefined => {
  const match = /^.*\/src\/(?<area>modules|features)\/(?<module>[^/]+)\/(?<rest>.+)$/u.exec(path);

  if (match === null) return undefined;
  const { area, module, rest } = match.groups ?? {};

  if (module === undefined || rest === undefined) return undefined;

  return { area: area === "features" ? "features" : "modules", module, rest };
};

/** Undefined for a specifier that leaves the package. */
const resolve = (specifier: string, filename: string, src: string): string | undefined => {
  if (specifier.startsWith("#/")) return join(src, specifier.slice(2));

  if (isRelative(specifier)) return join(dirname(filename), specifier);

  return undefined;
};

/** Only the testing module reaches into another module's lib/, to make state no interface can make. */
const isAllowed = (from: Location | undefined, to: Location) => {
  if (/^index(?:\.tsx?)?$/u.test(to.rest)) return true;
  const sameArea = from?.area === to.area;

  if (sameArea && from.module === to.module) return true;

  return sameArea && from.module === "testing" && to.rest.startsWith("lib/");
};

export const moduleBoundaries = defineRule({
  create(context) {
    const filename = context.filename.replaceAll("\\", "/");
    const src = srcOf(filename);

    if (src === undefined) return {};
    const from = locate(filename);

    return forEachImport((specifier, node) => {
      const target = resolve(specifier, filename, src);
      const to = target === undefined ? undefined : locate(target);

      if (to === undefined || isAllowed(from, to)) return;

      context.report({
        message: `Import another module through its index.ts (#/${to.area}/${to.module}/index.ts), not its internals.`,
        node,
      });
    });
  },
  meta: {
    docs: {
      description:
        "Use a module through its index.ts, from other modules and from the rest of src alike. Its lib/ is hidden from all but the testing module.",
    },
    type: "problem",
  },
});
