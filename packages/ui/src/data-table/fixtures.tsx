import { expect } from "vite-plus/test";
import type { DataTableColumn } from "@quack/ui/data-table";
import { elementOf, slot } from "@quack/ui/testing/dom";

function columnsOf(count: number, size?: number): readonly DataTableColumn<{ id: string }>[] {
  return Array.from({ length: count }, (_item, index) => {
    const column = {
      cell: () => "value",
      header: `A rather long header ${index}`,
      id: `column-${index}`,
    };

    return size === undefined ? column : { ...column, size };
  });
}

const atEdge = { end: "atXEnd", start: "atXStart" } as const;

function pastEdge(root: HTMLElement, edge: "start" | "end"): boolean {
  return Object.hasOwn(root.dataset, "overflowX") && !Object.hasOwn(root.dataset, atEdge[edge]);
}

/** The live regions of the table: the first says its sorting, the second what its empty slot shows. */
/** The two live regions of the table. */
interface LiveRegionElements {
  readonly empty: HTMLElement;
  readonly sorting: HTMLElement;
}

function regions(): LiveRegionElements {
  const found = [...slot("data-table").querySelectorAll<HTMLElement>("output")];
  const [sorting, empty] = found;

  if (found.length !== 2 || sorting === undefined || empty === undefined)
    throw new Error(`${found.length} live regions.`);

  return { empty, sorting };
}

/** What a live region says, as it is: no matcher folding its spaces. */
function sortSaid(): string | null {
  return regions().sorting.textContent;
}

function emptySaid(): string | null {
  return regions().empty.textContent;
}

function headerHeight(): number {
  return elementOf(HTMLElement, document.querySelector("thead")).getBoundingClientRect().height;
}

function backgroundOf(element: Element): string {
  return getComputedStyle(element).backgroundColor;
}

/** Waits until every color change of the rows and their cells has run its course. */
async function rowsSettled(): Promise<void> {
  await expect
    .poll(() =>
      [...document.querySelectorAll("tbody tr, tbody td")].some(
        (element) => element.getAnimations().length > 0,
      ),
    )
    .toBe(false);
}

type Paged = {
  readonly page?: number | undefined;
  readonly orderBy?: "name" | undefined;
  readonly dir?: "asc" | "desc" | undefined;
};

export {
  columnsOf,
  pastEdge,
  regions,
  sortSaid,
  emptySaid,
  headerHeight,
  backgroundOf,
  rowsSettled,
};

export type { Paged, LiveRegionElements };
