import { page } from "vite-plus/test/browser";
import type { Locator } from "vite-plus/test/browser";

/** `node` as a `type`, or a failed test when it is missing or of another type. */
export function elementOf<Instance extends Element>(
  type: abstract new (...args: never) => Instance,
  node: Element | null | undefined,
): Instance {
  if (!(node instanceof type))
    throw new TypeError(`Expected a ${type.name}, found ${node?.tagName ?? "nothing"}.`);

  return node;
}

/** The box a menu's checkbox item draws before its label. */
export function checkboxBox(item: Element): HTMLElement {
  return elementOf(HTMLElement, item.querySelector("span[aria-hidden]"));
}

/** The element of `data-slot` `name`, the first of the page. */
export function slot(name: string): HTMLElement {
  return elementOf(HTMLElement, document.querySelector(`[data-slot=${name}]`));
}

/** The button in the header of the column titled `name`: it sorts the column, or opens its filter. */
export function headerButton(name: string): Locator {
  return page.getByRole("columnheader", { exact: true, name }).getByRole("button");
}
