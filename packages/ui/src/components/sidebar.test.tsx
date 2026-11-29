import type { ReactElement } from "react";
import { setPlatform } from "@ui-sdk/core/testing";
import { describe, expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import { render } from "vitest-browser-react";
import type { RenderResult } from "vitest-browser-react";

import {
  Sidebar,
  SidebarContent,
  SidebarProvider,
  SidebarTrigger,
} from "@quack/ui/components/sidebar";

vi.setConfig({ testTimeout: 15_000 });

async function renderSidebar(
  props: Pick<React.ComponentProps<typeof Sidebar>, "side" | "collapsible">,
): Promise<RenderResult> {
  function sidebarContent(): ReactElement {
    return (
      <SidebarContent>
        <a href="/somewhere">Somewhere</a>
      </SidebarContent>
    );
  }

  return await render(
    <SidebarProvider>
      <Sidebar {...props}>{sidebarContent()}</Sidebar>
      <SidebarTrigger />
    </SidebarProvider>,
  );
}

function sidebar(): HTMLElement | null {
  return document.querySelector<HTMLElement>("[data-slot=sidebar][data-state]");
}

describe("the Sidebar on a narrow screen", () => {
  it.each(["left", "right"] as const)(
    "opens as a sheet from the %s and closes with Escape",
    async (side) => {
      expect.hasAssertions();

      await page.viewport(400, 700);
      await renderSidebar({ side });
      expect(page.getByRole("dialog").elements()).toHaveLength(0);

      await page.getByRole("button", { name: "Toggle Sidebar" }).click();

      const sheet = page.getByRole("dialog", { name: "Sidebar" });
      await expect.element(sheet).toBeVisible();
      await expect.element(sheet).toHaveAttribute("data-side", side);
      await expect.element(page.getByRole("link", { name: "Somewhere" })).toBeVisible();
      // Once it has slid in, it rests against its edge.
      await expect
        .poll(() => {
          const { left, right } = sheet.element().getBoundingClientRect();

          return { left, right: window.innerWidth - right }[side];
        })
        .toBe(0);

      await userEvent.keyboard("{Escape}");
      await expect.poll(() => page.getByRole("dialog").elements()).toHaveLength(0);
    },
  );
});

describe("the Sidebar on a wide screen", () => {
  it.each([
    ["apple", "Meta"],
    ["other", "Control"],
  ] as const)(
    "collapses and expands, on %s, with %s+B, which its trigger tells assistive tech",
    async (platform, mod) => {
      expect.hasAssertions();

      setPlatform(platform);
      await page.viewport(1200, 700);

      await renderSidebar({ collapsible: "icon" });

      await expect
        .element(page.getByRole("button", { name: "Toggle Sidebar" }))
        .toHaveAttribute("aria-keyshortcuts", `${mod}+B`);
      expect(sidebar()).toHaveAttribute("data-state", "expanded");

      await userEvent.keyboard(`{${mod}>}b{/${mod}}`);
      await expect.poll(() => sidebar()?.dataset["state"]).toBe("collapsed");

      await userEvent.keyboard(`{${mod}>}b{/${mod}}`);
      await expect.poll(() => sidebar()?.dataset["state"]).toBe("expanded");
    },
  );
});
