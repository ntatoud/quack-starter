import { describe, expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";
import type { Locator } from "vite-plus/test/browser";

import { renderApp } from "#/testing/render-app.tsx";
import type { RenderAppOptions, RenderedApp } from "#/testing/render-app.tsx";

vi.setConfig({ testTimeout: 15_000 });

function api(): Response {
  return new Response(null, { status: 404 });
}

async function visit(options: Omit<RenderAppOptions, "api"> = {}): Promise<RenderedApp> {
  return await renderApp("/app/settings/preferences", { api, ...options });
}

function theme(): Locator {
  return page.getByRole("radiogroup", { name: "Theme" });
}

function sidebar(): Locator {
  return page.getByRole("radiogroup", { name: "Sidebar" });
}

describe("the preferences page", () => {
  it("follows the operating system's theme, with the sidebar on the left, by default", async () => {
    expect.hasAssertions();

    await visit();

    await expect.element(theme().getByRole("radio", { name: "System" })).toBeChecked();
    await expect.element(theme()).toHaveAccessibleDescription(/on this device/u);
    await expect.element(sidebar().getByRole("radio", { name: "Left" })).toBeChecked();
    await expect.element(sidebar()).toHaveAccessibleDescription(/on this device/u);
  });

  it("starts from the Preferences of the device", async () => {
    expect.hasAssertions();

    await visit({ preferences: { colorScheme: "dark", sidebarSide: "right" } });

    await expect.element(theme().getByRole("radio", { name: "Dark" })).toBeChecked();
    await expect.element(sidebar().getByRole("radio", { name: "Right" })).toBeChecked();
  });

  it("applies a choice as soon as it is made, with no button and no request", async () => {
    expect.hasAssertions();

    const { preferences, fetch } = await visit();
    const requested = fetch.mock.calls.length;

    await theme().getByRole("radio", { name: "Dark" }).click();
    await sidebar().getByRole("radio", { name: "Right" }).click();

    await expect.poll(() => preferences.colorScheme.get().value).toBe("dark");
    expect(preferences.sidebarSide.get().value).toBe("right");
    expect(page.getByRole("button", { name: "Save" }).elements()).toStrictEqual([]);
    expect(fetch).toHaveBeenCalledTimes(requested);
  });
});
