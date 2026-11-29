import type { KeyboardEvent, RefObject } from "react";

// Alt and Ctrl with a key belong to the browser and the app; Cmd with an arrow goes to the end, as on macOS.
function belongsToBrowser(event: KeyboardEvent<HTMLTableRowElement>): boolean {
  return (
    event.altKey ||
    event.ctrlKey ||
    (event.metaKey && !["ArrowUp", "ArrowDown"].includes(event.key))
  );
}

// As many rows as show below the header, in the viewport and the window both (a table of unbounded height is as
// tall as its rows).
function pageOf({ viewport, headerHeight }: RowKeyboard, rowHeight: number): number {
  const box = viewport.current?.getBoundingClientRect();

  if (box === undefined) return 1;
  const shown = Math.min(box.bottom, window.innerHeight) - Math.max(box.top + headerHeight, 0);

  return Math.max(1, Math.floor(shown / Math.max(1, rowHeight)));
}

function moveOf(
  event: KeyboardEvent<HTMLTableRowElement>,
  keyboard: RowKeyboard,
): number | undefined {
  const { index, rowCount } = keyboard;
  const page = pageOf(keyboard, event.currentTarget.offsetHeight);

  // Cmd reaches here with an arrow only: with any other key, it belongs to the browser.
  if (event.metaKey) return { ArrowDown: rowCount - 1, ArrowUp: 0 }[event.key];

  return {
    ArrowDown: index + 1,
    ArrowUp: index - 1,
    End: rowCount - 1,
    Home: 0,
    PageDown: index + page,
    PageUp: index - page,
  }[event.key];
}

/** What the keys of a row need to know of the table it sits in. */
export interface RowKeyboard {
  readonly index: number;
  readonly rowCount: number;
  readonly viewport: RefObject<HTMLElement | null>;
  readonly headerHeight: number;
  readonly selecting: boolean;
  readonly focusRow: (index: number) => void;
  /** What Enter does: opens the row, or follows its link. */
  readonly open: (event: KeyboardEvent<HTMLTableRowElement>) => void;
}

/** The arrow keys, Page Up and Down, Home and End move between rows; Enter opens one. */
export function onRowKeyDown(
  event: KeyboardEvent<HTMLTableRowElement>,
  keyboard: RowKeyboard,
): void {
  if (event.target !== event.currentTarget || belongsToBrowser(event)) return;
  const move = moveOf(event, keyboard);

  if (move !== undefined && !event.shiftKey) {
    event.preventDefault();
    keyboard.focusRow(move);
  } else if (event.key === " ") {
    // The browser would scroll a page and leave the focused row behind. With a selection, the row part of it handles
    // Space (and skips the primitive's handler once this one prevents the default).
    if (!keyboard.selecting) event.preventDefault();
  } else if (event.key === "Enter" && !event.repeat) keyboard.open(event);
}
