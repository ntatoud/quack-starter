import type { ReactElement } from "react";
import { describe, expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import {
  DataTableEmptyState,
  DataTableErrorState,
  DataTableLoadingState,
  DataTableLoadMore,
} from "@quack/ui/data-table";

import { render } from "vitest-browser-react";

vi.setConfig({ testTimeout: 15_000 });

describe("the DataTableLoadingState", () => {
  it("says it is loading, for the live region of its table, and hides its skeleton lines from assistive tech", async () => {
    expect.hasAssertions();

    await render(<DataTableLoadingState rows={2} />);

    await expect.element(page.getByText("Loading…")).toBeInTheDocument();
    // Its table's live region says it: one of its own, mounted with its text, is often not read.
    expect(page.getByRole("status").elements()).toHaveLength(0);
    expect(document.querySelectorAll("[aria-hidden=true]")).toHaveLength(2);
  });
});

describe("the DataTableLoadingState, many rows", () => {
  it("fades its lines no further than half", async () => {
    expect.hasAssertions();

    await render(<DataTableLoadingState rows={10} />);
    await expect.element(page.getByText("Loading…")).toBeInTheDocument();

    const opacities = [...document.querySelectorAll<HTMLElement>("[aria-hidden=true]")].map(
      (line) => Number(getComputedStyle(line).opacity),
    );

    expect(opacities).toHaveLength(10);
    expect(Math.min(...opacities)).toBeGreaterThanOrEqual(0.5);
    expect(opacities[0]).toBe(1);
  });
});

describe("the DataTableEmptyState", () => {
  it("says there is no data, or what the app says instead", async () => {
    expect.hasAssertions();

    const screen = await render(<DataTableEmptyState />);
    await expect.element(page.getByText("No data")).toBeVisible();

    await screen.rerender(<DataTableEmptyState>No user yet</DataTableEmptyState>);
    await expect.element(page.getByText("No user yet")).toBeVisible();
    expect(page.getByRole("button").elements()).toHaveLength(0);
  });

  it("says nothing matches a search or a filter, and offers to clear them", async () => {
    expect.hasAssertions();

    const onReset = vi.fn<() => void>();
    const screen = await render(<DataTableEmptyState searchTerm="ada" onReset={onReset} />);
    await expect.element(page.getByText("No results for “ada”")).toBeVisible();

    await page.getByRole("button", { name: "Clear filters" }).click();
    expect(onReset).toHaveBeenCalledOnce();

    await screen.rerender(<DataTableEmptyState filtered onReset={onReset} />);
    await expect.element(page.getByText("No results", { exact: true })).toBeVisible();
  });
});

describe("the DataTableErrorState", () => {
  it("alerts and retries", async () => {
    expect.hasAssertions();

    const retry = vi.fn<() => void>();
    await render(<DataTableErrorState retry={retry} />);
    await expect.element(page.getByRole("alert")).toHaveTextContent("Something went wrong");

    await page.getByRole("button", { name: "Try again" }).click();

    expect(retry).toHaveBeenCalledOnce();
  });

  it("keeps the focus on the retry while it runs", async () => {
    expect.hasAssertions();

    const retry = vi.fn<() => void>();
    const screen = await render(<DataTableErrorState retry={retry} />);
    const button = page.getByRole("button", { name: "Try again" });
    await button.click();
    await expect.element(button).toHaveFocus();

    await screen.rerender(<DataTableErrorState retry={retry} retrying />);
    await expect.element(button).toHaveAttribute("aria-disabled", "true");
    await expect.element(button).toHaveFocus();
  });
});

describe("the DataTableErrorState, failing again", () => {
  it("reads the alert again, and leaves the focus on Try again", async () => {
    expect.hasAssertions();

    const retry = vi.fn<() => void>();
    const screen = await render(<DataTableErrorState retry={retry} failure={1} />);
    const button = page.getByRole("button", { name: "Try again" });
    await button.click();
    await expect.element(button).toHaveFocus();
    const alert = page.getByRole("alert").element();
    const node = button.element();

    await screen.rerender(<DataTableErrorState retry={retry} failure={2} />);

    await expect.element(button).toHaveFocus();
    expect(button.element()).toBe(node);
    expect(page.getByRole("alert").element()).not.toBe(alert);
    // The button is not part of what the alert reads.
    expect(alert.contains(node)).toBe(false);
  });
});

function loadMore(
  props: Readonly<
    Omit<React.ComponentProps<typeof DataTableLoadMore>, "onLoadMore"> & {
      onLoadMore?: () => void;
    }
  >,
): ReactElement {
  return <DataTableLoadMore onLoadMore={vi.fn<() => void>()} {...props} />;
}

describe("the DataTableLoadMore", () => {
  it("says how many rows are loaded, and keeps the focus while the next batch loads", async () => {
    expect.hasAssertions();
    const onLoadMore = vi.fn<() => void>();
    const screen = await render(loadMore({ hasMore: true, loaded: 10, onLoadMore, total: 30 }));
    await expect.element(page.getByRole("status")).toHaveTextContent("10 of 30");

    const button = page.getByRole("button", { name: "Load more" });
    await button.click();
    expect(onLoadMore).toHaveBeenCalledOnce();

    await screen.rerender(loadMore({ hasMore: true, loaded: 10, loading: true, total: 30 }));
    await expect.element(button).toHaveAttribute("aria-disabled", "true");
    await expect.element(button).toHaveFocus();
  });

  it("gives the focus to the count once the last batch takes the button away", async () => {
    expect.hasAssertions();
    const screen = await render(loadMore({ hasMore: true, loaded: 20, total: 30 }));
    await page.getByRole("button", { name: "Load more" }).click();
    await screen.rerender(loadMore({ hasMore: false, loaded: 30, total: 30 }));

    await expect.element(page.getByRole("status")).toHaveTextContent("30 of 30");
    await expect.element(page.getByRole("status")).toHaveFocus();
  });

  it("says how many rows are loaded when the total is unknown", async () => {
    expect.hasAssertions();
    await render(loadMore({ hasMore: true, loaded: 20 }));

    await expect.element(page.getByRole("status")).toHaveTextContent("20 loaded");
  });

  it("shows a ring on its count when the focus reaches it from the keyboard", async () => {
    expect.hasAssertions();
    const screen = await render(loadMore({ hasMore: true, loaded: 20, total: 30 }));
    const status = page.getByRole("status");
    await expect.element(status).toHaveTextContent("20 of 30");

    expect(getComputedStyle(status.element()).boxShadow).toBe("none");

    await userEvent.tab();
    await expect.element(page.getByRole("button", { name: "Load more" })).toHaveFocus();
    await userEvent.keyboard("{Enter}");
    await screen.rerender(loadMore({ hasMore: false, loaded: 30, total: 30 }));

    await expect.element(status).toHaveFocus();
    await expect.poll(() => getComputedStyle(status.element()).boxShadow).not.toBe("none");
  });
});
