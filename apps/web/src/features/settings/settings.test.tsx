import { Option } from "effect";
import { describe, expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";
import type { Locator } from "vite-plus/test/browser";

import type { ReadonlyRequest } from "#/lib/readonly-request.ts";
import { renderApp } from "#/testing/render-app.tsx";
import type { RenderAppOptions, RenderedApp } from "#/testing/render-app.tsx";

vi.setConfig({ testTimeout: 15_000 });

function api(request: ReadonlyRequest): Response {
  const { pathname } = new URL(request.url);

  if (pathname === "/api/grants") return Response.json([]);

  if (pathname === "/api/sign-out") return new Response(null, { status: 204 });

  return new Response(null, { status: 404 });
}

async function visit(
  url: string,
  options: Omit<RenderAppOptions, "api"> = {},
): Promise<RenderedApp> {
  return await renderApp(url, { api, ...options });
}

function heading(): Locator {
  return page.getByRole("heading", { level: 1 });
}

function menu(): Locator {
  return page.getByRole("navigation", { name: "Settings" });
}

function link(name: string): Locator {
  return menu().getByRole("link", { name });
}

function themeChoice(): Locator {
  return page.getByRole("radiogroup", { name: "Theme" });
}

describe("the settings", () => {
  it("name the section shown, and mark it in the menu", async () => {
    expect.hasAssertions();

    await visit("/app/settings/preferences");

    await expect.element(heading()).toHaveTextContent("Preferences");
    await expect.element(themeChoice()).toBeVisible();
    await expect.element(link("Preferences")).toHaveAttribute("aria-current", "page");
    await expect.element(link("Profile")).not.toHaveAttribute("aria-current");
  });

  it("list the AI Clients next to the Profile, the Email, the Password, and the Preferences", async () => {
    expect.hasAssertions();

    await visit("/app/settings/ai-clients");

    await expect.element(heading()).toHaveTextContent("AI Clients");
    expect(
      menu()
        .getByRole("link")
        .elements()
        .map((item) => item.textContent),
    ).toStrictEqual(["Profile", "Email", "Password", "Preferences", "AI Clients"]);
    await expect.element(link("AI Clients")).toHaveAttribute("aria-current", "page");
  });

  it("lead from one section to another", async () => {
    expect.hasAssertions();

    await visit("/app/settings/preferences");

    await link("Profile").click();

    await expect.element(heading()).toHaveTextContent("Profile");
    await expect.element(link("Profile")).toHaveAttribute("aria-current", "page");
    await expect.element(themeChoice()).not.toBeInTheDocument();
  });

  it.each(["left", "right"] as const)(
    "put their menu on the left of the section, level with its top, sidebar on the %s",
    async (sidebarSide) => {
      expect.hasAssertions();

      await visit("/app/settings/preferences", { preferences: { sidebarSide } });
      const nav = menu().element();
      const section = Option.getOrThrow(Option.fromNullOr(nav.nextElementSibling));

      await expect
        .poll(() => nav.getBoundingClientRect().left < section.getBoundingClientRect().left)
        .toBe(true);
      expect(nav.getBoundingClientRect().top).toBe(section.getBoundingClientRect().top);
    },
  );

  it("show the first section next to the menu on a wide screen, rather than the list a phone gets", async () => {
    expect.hasAssertions();

    const { router } = await visit("/app/settings");

    await expect.element(heading()).toHaveTextContent("Profile");
    expect(router.state.location.pathname).toBe("/app/settings/profile");
  });

  describe("on a phone", () => {
    it("list the sections, and the way to sign out", async () => {
      expect.hasAssertions();

      const { router } = await visit("/app/settings", { viewport: "phone" });

      await expect.element(page.getByRole("heading", { level: 1, name: "Settings" })).toBeVisible();
      await expect.element(page.getByRole("button", { name: "Sign out" })).toBeVisible();
      expect(router.state.location.pathname).toBe("/app/settings");

      await link("Profile").click();

      await expect.element(heading()).toHaveTextContent("Profile");
      expect(menu().elements()).toStrictEqual([]);
      await expect.element(page.getByRole("button", { name: "Back" })).toBeVisible();
    });
  });
});
