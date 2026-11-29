import { page } from "vite-plus/test/browser";

/** What the live regions of the page say, as a screen reader announces it: an empty one says nothing. */
function said(): string[] {
  const texts: string[] = [];

  for (const status of page.getByRole("status").elements()) {
    if (status.textContent !== "") texts.push(status.textContent);
  }

  return texts;
}

export { said };
