import { expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";
import { open, twoPages } from "#/features/users/users-fixtures.tsx";

vi.setConfig({ testTimeout: 15_000 });

async function pin(...titles: readonly string[]): Promise<void> {
  await page.getByRole("button", { name: "Columns" }).click();

  for (const title of titles)
    await page.getByRole("menuitemcheckbox", { name: `Pin ${title}` }).click();
}

function textOf(selector: string): string | null | undefined {
  return page.getByRole("table").element().querySelector(selector)?.textContent;
}

it("moves the cells of a column pinned to the start of every row, under its header", async () => {
  expect.hasAssertions();

  await open("/admin/users", twoPages());
  await expect.element(page.getByText("user-1@quack.dev")).toBeVisible();

  await pin("Email");

  await expect.poll(() => textOf("thead th")).toBe("Email");
  expect(textOf("tbody td")).toMatch(/^user-1@quack\.dev/u);
});

it("writes the columns pinned and hidden in the URL as lists of names", async () => {
  expect.hasAssertions();

  const { router } = await open("/admin/users?hidden=country", twoPages());
  await expect.element(page.getByText("user-1@quack.dev")).toBeVisible();

  await pin("Email", "Role");

  await expect.poll(() => router.history.location.search).toBe("?hidden=country&pinned=email,role");
  await expect.poll(() => textOf("thead tr")).toMatch(/^EmailRoleName/u);
});

it("reads the columns pinned from a link that holds their JSON", async () => {
  expect.hasAssertions();

  const pinned = encodeURIComponent(JSON.stringify(["email", "role"]));
  await open(`/admin/users?pinned=${pinned}`, twoPages());

  await expect.poll(() => textOf("thead tr")).toMatch(/^EmailRoleName/u);
});
