import { definePrimitive } from "@ui-sdk/core";
import type { PrimitiveContext } from "@ui-sdk/core";

interface SelectionBarState {
  count: number;
}

export interface SelectionBarOptions {
  /** How many rows are selected. */
  readonly count?: number;
  /** Clears the selection: what an agent's `clear` calls. */
  readonly onClear?: () => void;
  /** Where the focus goes from the bar once nothing is selected and it hides. */
  readonly focusOnEmpty?: () => HTMLElement | null | undefined;
}

/**
 * The bar of a table's selection. It hides with nothing selected; the count reaches screen readers from the first row
 * ticked (its `status` is in the page before it shows, as a region read only when its text changes), and the focus it
 * held once the selection clears (its clear button, a bulk action) goes to `focusOnEmpty`, by default the "select all"
 * box of the table that follows it.
 */
export const selectionBar = definePrimitive({
  agent: { actions: ["clear"], shown: (state) => state.count > 0 },
  // Typed here: `api` sorts before `state`, which would otherwise infer the options and the state first.
  api: (context: PrimitiveContext<SelectionBarOptions, SelectionBarState, string>) => ({
    clear: (): void => {
      context.options().onClear?.();
    },
    /** Moves the focus the bar held to where `focusOnEmpty` says. */
    handOffFocus: (bar: HTMLElement): void => {
      const active = document.activeElement;

      // The focus moved on by itself (a dialog the action opened): it stays there.
      if (active !== null && active !== document.body && !bar.contains(active)) return;
      // By default, the "select all" box of the nearest table around the bar.
      let around = bar.parentElement;

      while (around !== null && around.querySelector("[data-slot=data-table]") === null)
        around = around.parentElement;

      const target =
        context.options().focusOnEmpty?.() ??
        around?.querySelector<HTMLElement>("[data-slot=data-table] thead [role=checkbox]");

      target?.focus();
    },
  }),
  // Its slots are the bar and the status: `data-table-selection-bar`, and no element of its own for the root.
  name: "data-table-selection",
  options: { count: "number", focusOnEmpty: "value", onClear: "callback" },
  slots: (slot) => ({
    bar: slot({
      attrs: (state) => ({
        "aria-label": `${state.count} selected`,
        ...(state.count === 0 && { hidden: "" }),
      }),
      bind: (el, part) => {
        let hadFocus = false;

        function focused(): void {
          hadFocus = true;
        }

        function left(): void {
          // Hidden with the focus inside, the bar loses it to nothing: that blur is the one to act on. Any other (a
          // click on the page) lets the focus go for good.
          if (el.hidden === false) hadFocus = false;
        }

        // Once the bar hides, after the page shows that: the focus is gone or about to.
        const hiding = new MutationObserver(() => {
          if (el.hidden === false || !hadFocus) return;
          hadFocus = false;
          part.api.handOffFocus(el);
        });

        el.addEventListener("focusin", focused);
        el.addEventListener("focusout", left);
        hiding.observe(el, { attributeFilter: ["hidden"], attributes: true });

        return (): void => {
          el.removeEventListener("focusin", focused);
          el.removeEventListener("focusout", left);
          hiding.disconnect();
        };
      },
      role: "region",
    }),
    status: slot({
      role: "status",
    }),
  }),
  state: (options: SelectionBarOptions) => ({ count: options.count ?? 0 }),
  sync: (options: SelectionBarOptions) => ({ count: options.count ?? 0 }),
});
