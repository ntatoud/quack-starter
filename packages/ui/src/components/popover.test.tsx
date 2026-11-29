import type { ReactElement } from "react";
import { checkPattern } from "@ui-sdk/core/testing";
import { describe, expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import type { Locator } from "vite-plus/test/browser";
import { render } from "vitest-browser-react";

import { Button } from "@quack/ui/components/button";
import {
  Popover,
  PopoverClose,
  PopoverContent,
  PopoverDescription,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger,
} from "@quack/ui/components/popover";

vi.setConfig({ testTimeout: 15_000 });

function trigger(): Locator {
  return page.getByRole("button", { name: "Share" });
}

function popover(): Locator {
  return page.getByRole("dialog", { name: "Share the board" });
}

async function open(): Promise<void> {
  function header(): ReactElement {
    return (
      <PopoverHeader>
        <PopoverTitle>Share the board</PopoverTitle>
        <PopoverDescription>Anyone with the link can see it.</PopoverDescription>
      </PopoverHeader>
    );
  }

  function sharedContent(): ReactElement {
    return (
      <PopoverContent>
        {header()}
        <PopoverClose render={<Button />}>Done</PopoverClose>
      </PopoverContent>
    );
  }

  function sharePopover(): ReactElement {
    return (
      <Popover>
        <PopoverTrigger render={<Button />}>Share</PopoverTrigger>
        {sharedContent()}
      </Popover>
    );
  }

  // A control after the popover: Tab from its last one moves on to the page, which checkPattern follows.
  await render(
    <>
      {sharePopover()}
      <Button>Next</Button>
    </>,
  );

  await trigger().click();
  await expect.element(popover()).toBeVisible();
}

describe("the Popover", () => {
  it("is a dialog named and described by its title and description", async () => {
    expect.hasAssertions();

    await open();

    await expect.element(popover()).toHaveAccessibleDescription("Anyone with the link can see it.");
    await checkPattern(popover().element(), "dialog");
  });

  it("closes on Escape and gives the focus back to its trigger", async () => {
    expect.hasAssertions();

    await open();

    await userEvent.keyboard("{Escape}");

    await expect.element(popover()).not.toBeInTheDocument();
    await expect.element(trigger()).toHaveFocus();
  });

  it("closes on its Close part and gives the focus back to its trigger", async () => {
    expect.hasAssertions();

    await open();

    await page.getByRole("button", { name: "Done" }).click();

    await expect.element(popover()).not.toBeInTheDocument();
    await expect.element(trigger()).toHaveFocus();
  });
});
