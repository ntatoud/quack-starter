import { useState } from "react";

// A filter added, or emptied from its editor, lives here while it has no value; once it has seen itself empty, a
// value takes over saying it is shown, so going back to a URL without it hides it. Waiting to have seen it empty
// matters when the value changes a render later than this state, as through a router.
interface Entry {
  readonly seenEmpty: boolean;
  /** Shown until a value arrives, which then shows it: its going later hides it. */
  readonly untilValue?: boolean;
}

function closedIf<Key extends string>(current: Key | null, key: Key): Key | null {
  if (current === key) return null;

  return current;
}

export interface AddedFilters<Key extends string> {
  /** Shows and opens a filter. */
  readonly add: (key: Key) => void;
  readonly clear: () => void;
  readonly isOpen: (key: Key) => boolean;
  readonly isShown: (key: Key) => boolean;
  /** Keeps the filter shown once its value is emptied, as a filter with no value yet. */
  readonly keep: (key: Key) => void;
  /** Undoes `keep` once a value follows the emptying: the value shows the filter, and its going hides it. */
  readonly release: (key: Key) => void;
  readonly remove: (key: Key) => void;
  readonly setOpen: (key: Key, isOpen: boolean) => void;
}

export function useAddedFilters<Key extends string>(
  hasValue: (key: Key) => boolean,
): AddedFilters<Key> {
  const [added, setAdded] = useState<ReadonlyMap<Key, Entry>>(new Map());
  const [open, setOpen] = useState<Key | null>(null);

  const next = new Map<Key, Entry>();
  let changed = false;

  for (const [key, entry] of added) {
    if (!hasValue(key)) {
      next.set(key, { ...entry, seenEmpty: true });

      if (!entry.seenEmpty) changed = true;
    } else if (entry.seenEmpty || entry.untilValue === true) changed = true;
    else next.set(key, entry);
  }

  if (changed) setAdded(next);

  // A filter that goes, on Back say, closes: Forward does not bring it back open.
  if (open !== null && !hasValue(open) && !next.has(open)) setOpen(null);

  function waitForEmpty(key: Key): void {
    setAdded((keys) => new Map(keys).set(key, { seenEmpty: false }));
  }

  return {
    // A filter that already holds a value is shown by it: opening it adds nothing to wait for.
    add: (key: Key): void => {
      if (!hasValue(key)) waitForEmpty(key);
      setOpen(key);
    },
    clear: (): void => {
      setAdded(new Map());
      setOpen(null);
    },
    isOpen: (key: Key): boolean => open === key,
    isShown: (key: Key): boolean => hasValue(key) || added.has(key),
    keep: waitForEmpty,
    release: (key: Key): void => {
      setAdded((keys) => {
        const entry = keys.get(key);

        if (entry === undefined) return keys;

        return new Map(keys).set(key, { ...entry, untilValue: true });
      });
    },
    remove: (key: Key): void => {
      setAdded((keys) => new Map([...keys].filter(([other]) => other !== key)));
      setOpen((current) => closedIf(current, key));
    },
    setOpen: (key: Key, isOpen: boolean): void => {
      setOpen((current) => {
        if (isOpen) {
          return key;
        }

        return closedIf(current, key);
      });
    },
  };
}
