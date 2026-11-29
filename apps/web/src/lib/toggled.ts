/** `set` with `item` in it when `on`, out of it otherwise: a new Set, as React state needs. */
export function toggled<Item>(set: ReadonlySet<Item>, item: Item, on: boolean): ReadonlySet<Item> {
  const next = new Set(set);

  if (on) next.add(item);
  else next.delete(item);

  return next;
}
