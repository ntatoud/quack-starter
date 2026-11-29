import { useState } from "react";

import type { DataTableStateValue, DataTableStore } from "#/data-table/lib/state.ts";

/** Keeps the state of a table in memory: it starts again from `initial` whenever the table mounts. */
export function useMemoryDataTableStore<State extends DataTableStateValue>(
  initial: State = {} as State,
): DataTableStore<State> {
  const [state, setState] = useState(initial);

  return {
    state,
    update: (next) => {
      setState(next);
    },
  };
}
