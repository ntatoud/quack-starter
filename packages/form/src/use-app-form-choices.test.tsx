import { describe, expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import { render } from "vitest-browser-react";
import { ColorForm, OptionalColorForm } from "#/testing/color-form.tsx";
import { ToggleForm } from "#/testing/toggle-form.tsx";

vi.setConfig({ testTimeout: 15_000 });

describe("field.Select", () => {
  it("opens a list as wide as its control, not as the page", async () => {
    expect.hasAssertions();

    await page.viewport(1280, 800);
    await render(<ColorForm control="Select" />);
    const select = page.getByRole("combobox", { name: "Color" });

    await select.click();
    const listbox = page.getByRole("listbox");
    await expect.element(listbox).toBeVisible();

    // Polled: the list grows from 95% of its width as it opens.
    await expect
      .poll(() => listbox.element().getBoundingClientRect().width)
      .toBe(select.element().getBoundingClientRect().width);
  });

  it("is named by its label, and focused and described by its error after a submit that fails", async () => {
    expect.hasAssertions();

    const submitted: string[] = [];
    await render(
      <ColorForm
        control="Select"
        onSubmit={(color) => {
          submitted.push(color);
        }}
      />,
    );
    const select = page.getByRole("combobox", { name: "Color" });

    await page.getByRole("button", { name: "Save" }).click();

    await expect.element(select).toHaveFocus();
    await expect.element(select).toHaveAttribute("aria-invalid", "true");
    // `ui-sdk`'s Field puts the error of a control it does not own ahead of the description: both are said.
    await expect.element(select).toHaveAccessibleDescription(/Your favorite\./u);
    await expect.element(select).toHaveAccessibleDescription(/Choose a color/u);
    expect(submitted).toStrictEqual([]);

    await select.click();
    await page.getByRole("option", { name: "Blue" }).click();

    await expect.poll(() => select.element().textContent).toContain("Blue");
    await expect.element(select).toBeValid();
    await page.getByRole("button", { name: "Save" }).click();
    await expect.poll(() => submitted).toEqual(["blue"]);
  });

  it("stays quiet when its list is closed without a choice, before any submit", async () => {
    expect.hasAssertions();

    await render(<ColorForm control="Select" />);
    const select = page.getByRole("combobox", { name: "Color" });

    await select.click();
    await userEvent.keyboard("{Escape}");

    await expect.element(select).not.toHaveAttribute("aria-invalid", "true");
    await expect.element(select).toHaveAccessibleDescription("Your favorite.");
  });

  it("empties a field that may stay empty with its none option", async () => {
    expect.hasAssertions();

    const submitted: (string | null)[] = [];
    await render(
      <OptionalColorForm
        control="Select"
        initial="blue"
        onSubmit={(color) => {
          submitted.push(color);
        }}
      />,
    );
    const select = page.getByRole("combobox", { name: "Color" });

    await select.click();
    await page.getByRole("option", { name: "No color" }).click();
    await page.getByRole("button", { name: "Save" }).click();

    await expect.poll(() => submitted).toEqual([null]);
  });
});

describe("field.Combobox", () => {
  it("opens a list about as wide as its control, not as the page", async () => {
    expect.hasAssertions();

    await page.viewport(1280, 800);
    await render(<ColorForm control="Combobox" />);
    const input = page.getByRole("combobox", { name: "Color" });

    await input.click();
    const listbox = page.getByRole("listbox");
    await expect.element(listbox).toBeVisible();

    // Polled: the list grows from 95% of its width as it opens.
    await expect
      .poll(() => listbox.element().getBoundingClientRect().width)
      .toBeGreaterThanOrEqual(input.element().getBoundingClientRect().width);
    expect(listbox.element().getBoundingClientRect().width).toBeLessThan(window.innerWidth / 2);
  });

  it("picks an option found by its label", async () => {
    expect.hasAssertions();

    const submitted: string[] = [];
    await render(
      <ColorForm
        control="Combobox"
        onSubmit={(color) => {
          submitted.push(color);
        }}
      />,
    );
    const input = page.getByRole("combobox", { name: "Color" });

    await input.fill("gre");
    await expect.element(page.getByRole("option", { name: "Red" })).not.toBeInTheDocument();
    await page.getByRole("option", { name: "Green" }).click();

    await expect.element(input).toHaveValue("Green");
    await page.getByRole("button", { name: "Save" }).click();
    await expect.poll(() => submitted).toEqual(["green"]);
  });

  it("is focused and described by its error after a submit that fails", async () => {
    expect.hasAssertions();

    await render(<ColorForm control="Combobox" />);
    const input = page.getByRole("combobox", { name: "Color" });

    await page.getByRole("button", { name: "Save" }).click();

    await expect.element(input).toHaveFocus();
    await expect.element(input).toBeInvalid();
    await expect.element(input).toHaveAccessibleDescription("Your favorite. Choose a color");

    await userEvent.keyboard("Blu");
    await page.getByRole("option", { name: "Blue" }).click();

    await expect.element(input).toBeValid();
  });

  it("empties a field that may stay empty with its Clear button", async () => {
    expect.hasAssertions();

    const submitted: (string | null)[] = [];
    await render(
      <OptionalColorForm
        control="Combobox"
        initial="green"
        onSubmit={(color) => {
          submitted.push(color);
        }}
      />,
    );

    await expect.element(page.getByRole("combobox", { name: "Color" })).toHaveValue("Green");
    await page.getByRole("button", { name: "Clear" }).click();
    await page.getByRole("button", { name: "Save" }).click();

    await expect.poll(() => submitted).toEqual([null]);
    await expect.element(page.getByRole("combobox", { name: "Color" })).toHaveValue("");
  });
});

describe("field.Switch", () => {
  it("is a switch named by its label and described by its description, in its state", async () => {
    expect.hasAssertions();

    await render(<ToggleForm initial onChange={vi.fn<() => void>()} />);
    const toggle = page.getByRole("switch", { name: "Newsletter" });

    await expect.element(toggle).toBeChecked();
    await expect.element(toggle).toHaveAccessibleDescription("Once a month.");
  });

  it("turns on and off with a click or the keyboard", async () => {
    expect.hasAssertions();

    const changes: boolean[] = [];
    await render(
      <ToggleForm
        initial={false}
        onChange={(value) => {
          changes.push(value);
        }}
      />,
    );
    const toggle = page.getByRole("switch", { name: "Newsletter" });

    await toggle.click();
    await expect.element(toggle).toBeChecked();
    await userEvent.keyboard(" ");

    await expect.element(toggle).not.toBeChecked();
    expect(changes).toStrictEqual([true, false]);
  });

  it("turns on from a click on its label", async () => {
    expect.hasAssertions();

    await render(<ToggleForm initial={false} onChange={vi.fn<() => void>()} />);

    await page.getByText("Newsletter", { exact: true }).click();

    await expect.element(page.getByRole("switch", { name: "Newsletter" })).toBeChecked();
  });
});
