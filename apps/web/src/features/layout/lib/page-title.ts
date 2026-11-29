import { brand } from "@quack/brand/brand";
import { useEffect } from "react";

/** The title of a page, from its most specific segment, then the name of the app. A blank segment is dropped. */
export const pageTitle = (...segments: readonly string[]): string =>
  [
    ...segments.map((segment) => segment.trim()).filter((segment) => segment !== ""),
    brand.pageTitleSuffix,
  ].join(" | ");

/**
 * Titles the page with what only its data tells, such as the name of a User, once it is loaded: `title`, then the
 * pages that lead to it. Until then the title stays the one of the route's `head`, which runs before the data loads in
 * the browser.
 */
export const usePageTitle = (title: string | undefined, ...parents: readonly string[]): void => {
  const full = title === undefined ? undefined : pageTitle(title, ...parents);
  useEffect(() => {
    if (full !== undefined) document.title = full;
  }, [full]);
};
