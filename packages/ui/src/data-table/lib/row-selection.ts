import { createChange, createSelection, definePrimitive } from "@ui-sdk/core";
import type { ChangeDetails, PrimitiveContext } from "@ui-sdk/core";

interface RowSelectionState {
  selected: string[];
}

interface PressOptions {
  readonly range?: boolean;
  readonly event?: Event;
}

/** A row as an agent picks it: named as its checkbox. */
interface AgentRow {
  readonly label: string;
  readonly value: string;
}

// Clears the rows given once they are all selected, and selects them all otherwise.
function toggledAll(current: readonly string[], ids: readonly string[]): string[] {
  if (ids.length > 0 && ids.every((id) => current.includes(id))) {
    const shown = new Set(ids);

    return current.filter((id) => !shown.has(id));
  }

  return [...new Set([...current, ...ids])];
}

/** A row a table shows, for the selection: `selectable` is false for a row that cannot be ticked. */
export interface RowSelectionRow {
  readonly value: string;
  readonly label?: string | undefined;
  readonly selectable: boolean;
}

export type RowSelectionReason = "item-press" | "select-all" | "clear";

export interface RowSelectionOptions {
  /** The ids selected, in the order they were selected. */
  readonly selected?: readonly string[];
  readonly defaultSelected?: readonly string[];
  readonly onSelectedChange?: (
    selected: readonly string[],
    details: ChangeDetails<RowSelectionReason>,
  ) => void;
  /** The rows of the table, in order: the ones to select a range between, and select all. */
  readonly rows?: readonly RowSelectionRow[];
}

/**
 * The selection of the rows of a table: Space on a focused row, Shift + Space or Shift + click for the rows from the
 * last one ticked, select all for the rows shown, and the rows that cannot be ticked skipped by each. The ids selected
 * stay the table's own (`selected` and `onSelectedChange`): they last across pages, a sort or a filter, and the rows
 * in `rows` are those of the page.
 */
export const rowSelection = definePrimitive({
  agent: {
    actions: ["toggle", "selectAll", "clear"],
    items: (api) => api.items(),
  },
  // Typed here: `api` sorts before `state`, which would otherwise infer the options and the state first.
  api: (context: PrimitiveContext<RowSelectionOptions, RowSelectionState, string>) => {
    const change = createChange(context);

    function rows(): readonly RowSelectionRow[] {
      return context.options().rows ?? [];
    }

    function selectableIds(): string[] {
      return rows()
        .filter((row) => row.selectable)
        .map((row) => row.value);
    }

    const selection = createSelection(context, {
      key: "selected",
      multiple: () => true,
      order: selectableIds,
      selectable: (id) => selectableIds().includes(id),
      set: (value, details) => change("selected", value, details),
    });

    // Shift is held when the box is pressed, not when it changes: the change event of a checkbox does not tell.
    let shiftOnPress = false;

    function press(id: string, { range = false, event }: PressOptions = {}): void {
      if (!selectableIds().includes(id)) return;
      const details = { reason: "item-press", ...(event && { event }) } as const;
      const anchor = selection.anchor();

      if (range && anchor !== null && selectableIds().includes(anchor)) {
        if (selection.isSelected(id)) {
          // The range is cleared, as it is ticked: from the last row pressed to this one.
          const order = selectableIds();

          const [from = 0, to = 0] = [order.indexOf(anchor), order.indexOf(id)].toSorted(
            (first, second) => first - second,
          );

          const cleared = new Set(order.slice(from, to + 1));
          change(
            "selected",
            context.store.get().selected.filter((selected) => !cleared.has(selected)),
            details,
          );
        } else {
          selection.extend(id, details);
        }

        selection.setAnchor(id);

        return;
      }

      selection.toggle(id, details);
    }

    return {
      /** Clears the selection, the rows of other pages with it. */
      clear: (): void => {
        change("selected", [], { reason: "clear" });
      },
      isSelected: selection.isSelected,
      /** What an agent picks a row from: the rows that can be selected, named as their checkbox. */
      items: (): AgentRow[] =>
        rows()
          .filter((row) => row.selectable)
          .map((row) => ({ label: row.label ?? row.value, value: row.value })),
      press,
      /** Whether Shift was held when the box was last pressed, once. */
      rememberShift: (held: boolean): void => {
        shiftOnPress = held;
      },
      /** Selects the rows of the table that can be. */
      selectAll: (): void => {
        const current = context.store.get().selected;
        change("selected", [...new Set([...current, ...selectableIds()])], {
          reason: "select-all",
        });
      },
      takeShift: (): boolean => {
        const held = shiftOnPress;
        shiftOnPress = false;

        return held;
      },
      /** Ticks or unticks a row. */
      toggle: (id: string): void => {
        press(id);
      },
      /** Selects every row of the table that can be, or clears them once they all are: other pages stay as they are. */
      toggleAll: (event?: Event): void => {
        change("selected", toggledAll(context.store.get().selected, selectableIds()), {
          reason: "select-all",
          ...(event && { event }),
        });
      },
    };
  },
  controlled: ["selected"],
  name: "data-table",
  options: {
    defaultSelected: "value",
    onSelectedChange: "callback",
    rows: "value",
    selected: "value",
  },
  slots: (slot) => ({
    box: slot({
      attrs: () => ({}),
      on: {
        keydown: (event, { api }) => {
          const press = event;

          if (press.key === " ") api.rememberShift(press.shiftKey);
        },
        pointerdown: (event, { api }) => {
          api.rememberShift(event.shiftKey);
        },
      },
    }),
    root: slot({
      attrs: () => ({ role: "group" }),
    }),
    row: slot<{ value: string }>({
      attrs: (state, part) => ({
        ...(state.selected.includes(part.key) && { "data-state": "selected" }),
      }),
      on: {
        keydown: (event, { el, key, api }) => {
          const press = event;

          if (press.target !== el || press.key !== " ") return;

          // Alt, Ctrl and Cmd with Space belong to the browser and the app.
          if (press.altKey || press.ctrlKey || press.metaKey) return;
          // The browser would scroll a page and leave the focused row behind.
          press.preventDefault();

          if (!press.repeat) api.press(key, { event: press, range: press.shiftKey });
        },
      },
      props: { value: "string" },
    }),
  }),
  state: (options: RowSelectionOptions) => ({
    selected: [...(options.selected ?? options.defaultSelected ?? [])],
  }),
  sync: (options: RowSelectionOptions) => ({
    ...(options.selected && { selected: [...options.selected] }),
  }),
});
