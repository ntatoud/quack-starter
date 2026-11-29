import type { ReactElement } from "react";
import { checkPattern } from "@ui-sdk/core/testing";
import { useState } from "react";
import { describe, expect, it, vi } from "vite-plus/test";
import type { Mock } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import type { Locator } from "vite-plus/test/browser";
import { render } from "vitest-browser-react";

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@quack/ui/components/alert-dialog";
import { Button } from "@quack/ui/components/button";

vi.setConfig({ testTimeout: 15_000 });

function DeleteUser(props: Readonly<{ onDelete: () => void }>): ReactElement {
  const [open, setOpen] = useState(false);

  function header(): ReactElement {
    return (
      <AlertDialogHeader>
        <AlertDialogTitle>Delete Ada?</AlertDialogTitle>
        <AlertDialogDescription>She loses access at once.</AlertDialogDescription>
      </AlertDialogHeader>
    );
  }

  function footer(): ReactElement {
    return (
      <AlertDialogFooter>
        <AlertDialogCancel>Cancel</AlertDialogCancel>
        <AlertDialogAction variant="destructive" onClick={props.onDelete}>
          Delete
        </AlertDialogAction>
        <AlertDialogAction
          onClick={() => {
            setOpen(false);
          }}
        >
          Done
        </AlertDialogAction>
      </AlertDialogFooter>
    );
  }

  return (
    <AlertDialog open={open} onOpenChange={setOpen}>
      <AlertDialogTrigger render={<Button />}>Delete user</AlertDialogTrigger>
      <AlertDialogContent>
        {header()}
        {footer()}
      </AlertDialogContent>
    </AlertDialog>
  );
}

function trigger(): Locator {
  return page.getByRole("button", { name: "Delete user" });
}

function dialog(): Locator {
  return page.getByRole("alertdialog", { name: "Delete Ada?" });
}

async function openDialog(): Promise<Mock<() => void>> {
  const onDelete = vi.fn<() => void>();
  await render(<DeleteUser onDelete={onDelete} />);
  await trigger().click();
  await expect.element(dialog()).toBeVisible();

  return onDelete;
}

describe("the AlertDialog", () => {
  it("follows the alert dialog pattern, described by its description", async () => {
    expect.hasAssertions();

    await openDialog();

    await checkPattern(dialog().element(), "alertdialog");
    await expect.element(dialog()).toHaveAccessibleDescription("She loses access at once.");
  });

  it("closes on Cancel, without acting, and gives the focus back to its trigger", async () => {
    expect.hasAssertions();

    const onDelete = await openDialog();

    await page.getByRole("button", { name: "Cancel" }).click();

    await expect.element(dialog()).not.toBeInTheDocument();
    await expect.element(trigger()).toHaveFocus();
    expect(onDelete).not.toHaveBeenCalled();
  });

  it("stays open on its action, which the caller closes", async () => {
    expect.hasAssertions();

    const onDelete = await openDialog();

    await page.getByRole("button", { exact: true, name: "Delete" }).click();
    expect(onDelete).toHaveBeenCalledOnce();
    await expect.element(dialog()).toBeVisible();

    await page.getByRole("button", { name: "Done" }).click();
    await expect.element(dialog()).not.toBeInTheDocument();
    await expect.element(trigger()).toHaveFocus();
  });

  it("closes on Escape", async () => {
    expect.hasAssertions();

    await openDialog();

    await userEvent.keyboard("{Escape}");

    await expect.element(dialog()).not.toBeInTheDocument();
  });
});
