/** A `Request` its reader cannot change: `Readonly<Request>` alone leaves the handlers of its `signal` settable. */
export type ReadonlyRequest = Readonly<Omit<Request, "signal">> & {
  readonly signal: Readonly<AbortSignal>;
};
