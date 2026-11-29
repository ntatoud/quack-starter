const RUN_MESSAGE =
  "Run an Effect only in the program's entry points; a test runs it with `it.effect` of `@effect/vitest`.";

const DECODE_MESSAGE =
  "Decode only at an edge (HTTP, the database, the configuration): data inside the program is trusted.";

interface RestrictedGlobal {
  readonly message: string;
  readonly name: string;
}

interface RestrictedProperty {
  readonly message: string;
  readonly object: string;
  readonly property: string;
}

const serverGlobals: readonly RestrictedGlobal[] = [
  { message: "Use Effect's `Clock` and `DateTime`.", name: "Date" },
  { message: "Use Effect's `Clock` and `Schedule`.", name: "setTimeout" },
  { message: "Use Effect's `Clock` and `Schedule`.", name: "setInterval" },
  { message: "Use Effect's `Clock` and `Schedule`.", name: "setImmediate" },
  { message: "Log through Effect's logger.", name: "console" },
  {
    message: "Use Effect's `Random` and `effect/crypto`, or the service that owns it.",
    name: "crypto",
  },
  { message: "Use Effect's `HttpClient`.", name: "fetch" },
  { message: "Use Effect's `HttpClient`, and `URL` for a query.", name: "URLSearchParams" },
];

const serverProperties: readonly RestrictedProperty[] = [
  { message: "Use Effect's `Random`.", object: "Math", property: "random" },
  {
    message: "Read the configuration through Effect's `Config`, in the module that owns it.",
    object: "process",
    property: "env",
  },
  ...[
    "runCallback",
    "runCallbackWith",
    "runFork",
    "runForkWith",
    "runPromise",
    "runPromiseExit",
    "runPromiseExitWith",
    "runPromiseWith",
    "runSync",
    "runSyncExit",
    "runSyncExitWith",
    "runSyncWith",
  ].map((property) => ({ message: RUN_MESSAGE, object: "Effect", property })),
  ...["mock", "doMock"].map((property) => ({
    message: "A test swaps a service through its Layer.",
    object: "vi",
    property,
  })),
  ...[
    "decode",
    "decodeEffect",
    "decodeExit",
    "decodeOption",
    "decodePromise",
    "decodeResult",
    "decodeSync",
    "decodeUnknownEffect",
    "decodeUnknownExit",
    "decodeUnknownOption",
    "decodeUnknownPromise",
    "decodeUnknownResult",
    "decodeUnknownSync",
  ].map((property) => ({ message: DECODE_MESSAGE, object: "Schema", property })),
];

const CONFIRM_MESSAGE =
  "Ask with the confirmation dialog of ui-sdk, never the browser's `confirm()`.";

const STORAGE_MESSAGE = "Browser storage has no owner: ask for one before adding it.";

const FETCH_MESSAGE = "Call the API through the `ApiClient` of `lib/api.ts`.";

const webGlobals: readonly RestrictedGlobal[] = [
  { message: CONFIRM_MESSAGE, name: "confirm" },
  { message: STORAGE_MESSAGE, name: "localStorage" },
  { message: STORAGE_MESSAGE, name: "sessionStorage" },
  { message: FETCH_MESSAGE, name: "fetch" },
];

const webProperties: readonly RestrictedProperty[] = ["window", "globalThis"].flatMap((object) => [
  { message: CONFIRM_MESSAGE, object, property: "confirm" },
  { message: STORAGE_MESSAGE, object, property: "localStorage" },
  { message: STORAGE_MESSAGE, object, property: "sessionStorage" },
  { message: FETCH_MESSAGE, object, property: "fetch" },
]);

interface RestrictedImport {
  readonly message: string;
  readonly name: string;
}

const serverImports: readonly RestrictedImport[] = [
  ...["node:fs", "node:fs/promises", "fs", "fs/promises"].map((name) => ({
    message: "Use Effect's `FileSystem`.",
    name,
  })),
  ...["node:http", "node:https", "http", "https"].map((name) => ({
    message: "Use Effect's `HttpClient`, and the `HttpServer` of Effect to serve.",
    name,
  })),
  ...["node:child_process", "child_process"].map((name) => ({
    message: "Run a process with Effect's `ChildProcess`.",
    name,
  })),
  ...["node:crypto", "crypto"].map((name) => ({
    message: "Use `effect/crypto`, or the service that owns it.",
    name,
  })),
];

// An owner of one of these is allowed it by an override, which replaces the whole rule for its files.
function serverPropertiesExcept(
  banned: (item: RestrictedProperty) => boolean,
): readonly RestrictedProperty[] {
  return serverProperties.filter((item) => !banned(item));
}

export {
  serverGlobals,
  serverProperties,
  webGlobals,
  webProperties,
  serverImports,
  serverPropertiesExcept,
};

export type { RestrictedGlobal, RestrictedProperty, RestrictedImport };
