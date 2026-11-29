import { checkPattern } from "@ui-sdk/core/testing";
import { describe, expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import { render } from "vitest-browser-react";

import { Switch } from "@quack/ui/components/switch";
import { slot } from "@quack/ui/testing/dom";

type OnCheckedChange = NonNullable<React.ComponentProps<typeof Switch>["onCheckedChange"]>;

vi.setConfig({ testTimeout: 15_000 });

describe("the Switch", () => {
  it("follows the switch pattern", async () => {
    expect.hasAssertions();

    const screen = await render(<Switch aria-label="Notifications" />);

    await expect(checkPattern(screen.container, "switch")).resolves.toBeUndefined();
  });

  it("toggles on Space and on a click, and reports each change", async () => {
    expect.hasAssertions();

    const onCheckedChange = vi.fn<OnCheckedChange>();

    await render(<Switch aria-label="Notifications" onCheckedChange={onCheckedChange} />);
    const control = page.getByRole("switch", { name: "Notifications" });

    await userEvent.keyboard("{Tab} ");
    await expect.element(control).toBeChecked();
    expect(onCheckedChange).toHaveBeenLastCalledWith(true, expect.anything());

    await control.click();
    await expect.element(control).not.toBeChecked();
    expect(onCheckedChange).toHaveBeenLastCalledWith(false, expect.anything());
  });

  it("slides its thumb to the end once checked", async () => {
    expect.hasAssertions();

    await render(<Switch aria-label="Notifications" />);
    const thumb = slot("switch-thumb");
    const resting = thumb.getBoundingClientRect().left;

    await page.getByRole("switch").click();
    await expect.poll(() => thumb.getBoundingClientRect().left).toBeGreaterThan(resting);
  });

  it("once disabled, says so and ignores Space", async () => {
    expect.hasAssertions();

    await render(<Switch aria-label="Notifications" disabled />);
    const control = page.getByRole("switch", { name: "Notifications" });

    await expect.element(control).toBeDisabled();
    control.element().focus();
    await userEvent.keyboard(" ");
    await expect.element(control).not.toBeChecked();
  });
});
