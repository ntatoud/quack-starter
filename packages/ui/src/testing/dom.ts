import { page } from "vite-plus/test/browser";
import type { Locator } from "vite-plus/test/browser";

/** `node` as a `type`, or a failed test when it is missing or of another type. */
export const elementOf = <T extends Element>(
  type: abstract new (...args: never) => T,
  node: Element | null | undefined,
): T => {
  if (!(node instanceof type))
    throw new TypeError(`Expected a ${type.name}, found ${node?.tagName ?? "nothing"}.`);

  return node;
};

/** The box a menu's checkbox item draws before its label. */
export const checkboxBox = (item: Element): HTMLElement =>
  elementOf(HTMLElement, item.querySelector("span[aria-hidden]"));

/** The element of `data-slot` `name`, the first of the page. */
export const slot = (name: string): HTMLElement =>
  elementOf(HTMLElement, document.querySelector(`[data-slot=${name}]`));

/** The button in the header of the column titled `name`: it sorts the column, or opens its filter. */
export const headerButton = (name: string): Locator =>
  page.getByRole("columnheader", { exact: true, name }).getByRole("button");
