import { checkPattern } from "@ui-sdk/core/testing";
import { describe, expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import { render } from "vitest-browser-react";

import { Checkbox } from "@quack/ui/components/checkbox";

vi.setConfig({ testTimeout: 15_000 });

describe("the Checkbox", () => {
  it("follows the checkbox pattern", async () => {
    expect.hasAssertions();

    const screen = await render(<Checkbox aria-label="Accept the terms" />);

    await expect(checkPattern(screen.container, "checkbox")).resolves.toBeUndefined();
  });

  it("checks on Space and reports it", async () => {
    expect.hasAssertions();

    const onCheckedChange =
      vi.fn<NonNullable<React.ComponentProps<typeof Checkbox>["onCheckedChange"]>>();

    await render(<Checkbox aria-label="Accept the terms" onCheckedChange={onCheckedChange} />);
    const control = page.getByRole("checkbox", { name: "Accept the terms" });

    await userEvent.keyboard("{Tab} ");

    await expect.element(control).toBeChecked();
    expect(onCheckedChange).toHaveBeenCalledExactlyOnceWith(true, expect.anything());
  });

  it("shows a check once checked, and a dash while partly checked", async () => {
    expect.hasAssertions();

    const screen = await render(<Checkbox aria-label="All rows" checked />);
    const control = page.getByRole("checkbox", { name: "All rows" });

    await expect.element(control).toContainHTML("lucide-check");

    await screen.rerender(<Checkbox aria-label="All rows" checked="indeterminate" />);

    await expect.element(control).toHaveAttribute("aria-checked", "mixed");
    await expect.element(control).toContainHTML("lucide-minus");
  });
});
