import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { RefCallback, RefObject } from "react";
import type { Virtualizer } from "@tanstack/react-virtual";

interface RowFocus {
  readonly activeRow: string | null;
  readonly focusRow: (index: number) => void;
  readonly keepRowFocus: RefCallback<HTMLTableRowElement>;
  readonly measureRow: RefCallback<HTMLTableRowElement>;
  readonly setActiveRow: (row: string | null) => void;
}

export type Viewport = RefObject<HTMLDivElement | null>;

/**
 * What held the focus (a row, a control of its own, the empty slot) goes: the focus lands on the scroll area rather
 * than the page.
 */
export function releaseFocusTo(viewport: Viewport, node: HTMLElement | null): void {
  if (node !== null && node.contains(document.activeElement))
    viewport.current?.focus({ preventScroll: true });
}

/**
 * The row that takes the Tab stop and the moves of the arrow keys between rows. Other rows (a page, a sorting, a
 * search) start from the top: the scroll of the old ones means nothing to them, and a row keyed by its index would
 * carry the Tab stop over from the last page. More rows of the same list, loaded at its end, keep their place.
 */
export function useRowFocus({
  viewport,
  virtualizer,
  rowCount,
  rowsKey,
}: {
  viewport: Viewport;
  virtualizer: Virtualizer<HTMLDivElement, Element>;
  rowCount: number;
  rowsKey: string | undefined;
}): RowFocus {
  const lastRowsKey = useRef(rowsKey);
  // A row asked for and not rendered yet: a new request, other rows, or the table gone, gives up on it.
  const focusFrame = useRef(0);
  useEffect(
    () => (): void => {
      cancelAnimationFrame(focusFrame.current);
    },
    [],
  );
  const [activeRow, setActiveRow] = useState<string | null>(null);
  // Before paint: the new rows never show at the old scroll.
  useLayoutEffect(() => {
    if (lastRowsKey.current === rowsKey) return;
    lastRowsKey.current = rowsKey;
    cancelAnimationFrame(focusFrame.current);
    viewport.current?.scrollTo({ top: 0 });
    setActiveRow(null);
  }, [rowsKey, viewport]);

  function focusRow(index: number): void {
    cancelAnimationFrame(focusFrame.current);
    const target = Math.min(Math.max(index, 0), rowCount - 1);

    function find(): HTMLElement | null | undefined {
      return viewport.current?.querySelector<HTMLElement>(`[data-row-index="${target}"]`);
    }

    const element = find();

    if (element !== null && element !== undefined) {
      element.focus();

      return;
    }

    // A row out of view in a virtual table is not rendered yet: it is once scrolled to, and measured, which may take
    // a few frames.
    virtualizer.scrollToIndex(target);
    let frames = 0;

    function retry(): void {
      const found = find();

      if (found !== null && found !== undefined) {
        found.focus();

        return;
      }

      // `+= 1`, not `++`: the compiler does not handle `++` on a variable a closure captures.
      frames += 1;

      if (frames < 10) focusFrame.current = requestAnimationFrame(retry);
    }

    focusFrame.current = requestAnimationFrame(retry);
  }

  // A row that goes (deleted, filtered out) with the focus, on it or on a control of its own (an action).
  function keepRowFocus(node: HTMLTableRowElement | null) {
    return () => {
      releaseFocusTo(viewport, node);
    };
  }

  // A focused row scrolled out of a virtual table leaves it too.
  function measureRow(node: HTMLTableRowElement | null) {
    virtualizer.measureElement(node);

    return () => {
      releaseFocusTo(viewport, node);
      // Lets the virtualizer forget the rows gone from the page.
      virtualizer.measureElement(null);
    };
  }

  return { activeRow, focusRow, keepRowFocus, measureRow, setActiveRow };
}

export type { RowFocus };
