import type { ReactElement } from "react";
import { Schema } from "effect";
import { describe, expect, it, onTestFinished, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import type { Locator } from "vite-plus/test/browser";
import { render } from "vitest-browser-react";
import { FieldRefusedError } from "#/field-refused.ts";
import { schemaFormOptions } from "#/schema-form-options.ts";
import { SubmitFailedError } from "#/submit-failed.ts";
import { NameForm } from "#/testing/name-form.tsx";
import { PasswordsForm } from "#/testing/passwords-form.tsx";
import { useAppForm } from "#/use-app-form.ts";
import type { FieldComponents } from "#/use-app-form.ts";

vi.setConfig({ testTimeout: 15_000 });

const Name = Schema.Struct({
  name: Schema.String.check(Schema.isNonEmpty({ message: "Name is required" })),
});

function height(element: Element): number {
  return element.getBoundingClientRect().height;
}

function renderDescribedName(field: FieldComponents): ReactElement {
  return (
    <field.Root>
      <field.Label>Name</field.Label>
      <field.Description>As others see it.</field.Description>
      <field.Text />
    </field.Root>
  );
}

function DescribedForm(): ReactElement {
  const form = useAppForm(schemaFormOptions(Name, { name: "" }));

  return (
    <form.AppForm>
      <form.Root className="flex w-80 flex-col gap-2 p-4">
        <form.AppField name="name">{renderDescribedName}</form.AppField>
        <form.SubmitButton>Save</form.SubmitButton>
      </form.Root>
    </form.AppForm>
  );
}

const Search = Schema.Struct({ query: Schema.String });

function SearchForm(): ReactElement {
  const form = useAppForm(schemaFormOptions(Search, { query: "" }));

  return (
    <form.AppField name="query">{(field) => <field.Text aria-label="Search" />}</form.AppField>
  );
}

const Credentials = Schema.Struct({
  password: Schema.String.check(Schema.isNonEmpty({ message: "Password is required" })),
});

function renderNewPassword(field: FieldComponents): ReactElement {
  return (
    <field.Root>
      <field.Label>Password</field.Label>
      <field.Password autoComplete="new-password" />
    </field.Root>
  );
}

function PasswordForm(): ReactElement {
  const form = useAppForm(schemaFormOptions(Credentials, { password: "" }));

  return (
    <form.AppForm>
      <form.Root className="flex w-80 flex-col gap-2 p-4">
        <form.AppField name="password">{renderNewPassword}</form.AppField>
        <form.SubmitButton>Save</form.SubmitButton>
      </form.Root>
    </form.AppForm>
  );
}

function passwordInput(): Locator {
  return page.getByLabelText("Password", { exact: true });
}

function announcements(): string[] {
  const region = page.getByRole("status").element();
  const texts: string[] = [];
  new MutationObserver(() => {
    texts.push(region.textContent);
  }).observe(region, {
    characterData: true,
    childList: true,
    subtree: true,
  });

  return texts;
}

function shown(text: string): Element[] {
  return page
    .getByText(text)
    .elements()
    .filter((element) => element.tagName !== "OUTPUT");
}

const nameInput = page.getByRole("textbox", { name: "Name" });

describe("field.Root", () => {
  it.for([
    { pixels: 28, size: "sm" },
    { pixels: 32, size: "md" },
    { pixels: 36, size: "lg" },
  ] as const)("gives the control the height of a $size button", async ({ size, pixels }) => {
    expect.hasAssertions();

    await render(<NameForm size={size} />);

    expect(height(page.getByRole("textbox", { name: "Name" }).element())).toBe(pixels);
    expect(height(page.getByRole("button", { name: "Save" }).element())).toBe(pixels);
  });
});

describe("field.Label", () => {
  it("names the control, and focuses it when clicked", async () => {
    expect.hasAssertions();

    await render(<NameForm />);
    const input = page.getByRole("textbox", { name: "Name" });

    await page.getByText("Name").click();

    await expect.element(input).toHaveFocus();
  });

  it("still names the control when it is visually hidden", async () => {
    expect.hasAssertions();

    await render(<NameForm labelClassName="sr-only" />);

    await expect.element(page.getByRole("textbox", { name: "Name" })).toBeVisible();
    expect(height(page.getByText("Name").element())).toBe(1);
  });
});

describe("field.Description", () => {
  it("describes the control, then the control's error after it", async () => {
    expect.hasAssertions();

    await render(<DescribedForm />);
    const input = page.getByRole("textbox", { name: "Name" });

    await expect.element(input).toHaveAccessibleDescription("As others see it.");

    await page.getByRole("button", { name: "Save" }).click();

    await expect.element(input).toHaveAccessibleDescription("As others see it. Name is required");
  });
});

describe("field.Text", () => {
  it("is described by its error after a submit that fails, until it is valid again", async () => {
    expect.hasAssertions();

    await render(<NameForm />);

    await page.getByRole("button", { name: "Save" }).click();

    await expect.element(nameInput).toHaveFocus();
    await expect.element(nameInput).toBeInvalid();
    await expect.element(nameInput).toHaveAccessibleDescription("Name is required");
    // The focused input says its error; an alert would say it twice.
    expect(page.getByRole("alert").elements()).toStrictEqual([]);

    await userEvent.keyboard("Ada");

    await expect.element(nameInput).toBeValid();
    await expect.element(nameInput).toHaveAccessibleDescription("");
  });

  it("stays quiet about a field the user has not touched", async () => {
    expect.hasAssertions();

    await render(<NameForm />);
    const input = page.getByRole("textbox", { name: "Name" });

    await input.click();
    await userEvent.tab();

    await expect.element(input).toBeValid();
    await expect.element(page.getByText("Name is required")).not.toBeInTheDocument();
  });

  it("works without a field.Root, named by its aria-label", async () => {
    expect.hasAssertions();

    await render(<SearchForm />);
    const input = page.getByRole("textbox", { name: "Search" });

    await input.fill("forms");

    await expect.element(input).toHaveValue("forms");
  });
});

describe("field.Password", () => {
  it("hides the password until the toggle is pressed, and hides it again", async () => {
    expect.hasAssertions();

    await render(<PasswordForm />);
    const input = passwordInput();
    const toggle = page.getByRole("button", { name: "Show password" });

    await input.fill("secret");

    await expect.element(input).toHaveAttribute("type", "password");
    await expect.element(toggle).toHaveAttribute("aria-pressed", "false");

    await toggle.click();

    await expect.element(input).toHaveAttribute("type", "text");
    await expect.element(input).toHaveValue("secret");
    await expect.element(toggle).toHaveAttribute("aria-pressed", "true");

    await toggle.click();

    await expect.element(input).toHaveAttribute("type", "password");
    await expect.element(toggle).toHaveAttribute("aria-pressed", "false");
  });

  it("goes from the input to the toggle with the keyboard", async () => {
    expect.hasAssertions();

    await render(<PasswordForm />);

    await passwordInput().click();
    await userEvent.tab();

    await expect.element(page.getByRole("button", { name: "Show password" })).toHaveFocus();
  });

  it("is described by its error after a submit that fails, and takes the focus", async () => {
    expect.hasAssertions();

    await render(<PasswordForm />);
    const input = passwordInput();

    await page.getByRole("button", { name: "Save" }).click();

    await expect.element(input).toHaveFocus();
    await expect.element(input).toBeInvalid();
    await expect.element(input).toHaveAccessibleDescription("Password is required");
  });
});

describe("form.SubmitButton", () => {
  it("follows the field in the tab order, and submits with Enter", async () => {
    expect.hasAssertions();

    const onSubmit = vi.fn<() => void>();
    await render(<NameForm onSubmit={onSubmit} />);

    await userEvent.tab();
    await userEvent.keyboard("Ada");
    await userEvent.tab();
    await expect.element(page.getByRole("button", { name: "Save" })).toHaveFocus();
    await userEvent.keyboard("{Enter}");

    await expect.poll(() => onSubmit).toHaveBeenCalledOnce();
  });

  it("keeps the focus and ignores every way to submit while the form submits", async () => {
    expect.hasAssertions();

    const response: PromiseWithResolvers<void> = Promise.withResolvers();

    const onSubmit = vi.fn<() => Promise<void>>(async () => {
      await response.promise;
    });

    await render(<NameForm onSubmit={onSubmit} />);
    const input = page.getByRole("textbox", { name: "Name" });
    const save = page.getByRole("button", { name: "Save" });

    await input.fill("Ada");
    await userEvent.tab();
    await userEvent.keyboard("{Enter}");

    // A disabled button would lose the focus to the page; this one says it is unavailable and keeps it.
    await expect.element(save).toHaveAttribute("aria-disabled", "true");
    await expect.element(save).toHaveFocus();
    await expect.element(save).toHaveStyle({ opacity: "0.5" });

    await userEvent.keyboard("{Enter}");
    await userEvent.keyboard(" ");
    await save.click({ force: true });
    await input.click();
    await userEvent.keyboard("{Enter}");
    expect(onSubmit.mock.calls).toStrictEqual([[expect.anything()]]);

    response.resolve();
    await expect.element(save).not.toHaveAttribute("aria-disabled");
    await expect.element(save).toHaveStyle({ opacity: "1" });
  });

  it("stays available while the form is invalid, so a submit can say why", async () => {
    expect.hasAssertions();

    await render(<NameForm />);
    const save = page.getByRole("button", { name: "Save" });

    await save.click();
    await expect.element(page.getByText("Name is required")).toBeVisible();

    await expect.element(save).not.toHaveAttribute("aria-disabled");
  });
});

describe("form.Root", () => {
  it("says the error of the focused field when Enter is pressed in it", async () => {
    expect.hasAssertions();

    await render(<NameForm />);
    const input = page.getByRole("textbox", { name: "Name" });

    await input.click();
    await userEvent.keyboard("{Enter}");

    // The focus has nowhere to move, so the live region says what the field's description would.
    await expect.element(page.getByRole("status")).toHaveTextContent("Name is required");
    await expect.element(input).toHaveFocus();

    await userEvent.keyboard("A");
    await expect.element(page.getByRole("status")).toHaveTextContent("");
  });

  it("moves the focus to the invalid field when the submit comes from elsewhere", async () => {
    expect.hasAssertions();

    await render(<NameForm />);

    await page.getByRole("button", { name: "Save" }).click();

    await expect.element(page.getByRole("textbox", { name: "Name" })).toHaveFocus();
    // The field describes itself on focus: saying it again would repeat it.
    await expect.element(page.getByRole("status")).toHaveTextContent("");
  });

  it("shows and says why a submit failed, and leaves the focus where it is", async () => {
    expect.hasAssertions();

    const onSubmit = vi
      .fn<() => Promise<void>>()
      .mockRejectedValue(new SubmitFailedError("Could not save. Try again."));

    await render(<NameForm onSubmit={onSubmit} />);
    const save = page.getByRole("button", { name: "Save" });

    await page.getByRole("textbox", { name: "Name" }).fill("Ada");
    await save.click();

    await expect.element(page.getByRole("status")).toHaveTextContent("Could not save. Try again.");
    await expect.element(page.getByText("Could not save. Try again.").first()).toBeVisible();
    await expect.element(save).toHaveFocus();
  });

  it("shows a refusal of one field on that field, focuses it, and clears it on an edit", async () => {
    expect.hasAssertions();

    const onSubmit = vi
      .fn<() => Promise<void>>()
      .mockRejectedValue(new FieldRefusedError("name", "This name is taken."));

    await render(<NameForm onSubmit={onSubmit} />);
    const input = page.getByRole("textbox", { name: "Name" });

    await input.fill("Ada");
    await page.getByRole("button", { name: "Save" }).click();

    await expect.element(input).toHaveFocus();
    await expect.element(input).toHaveAttribute("aria-invalid", "true");
    await expect.element(input).toHaveAccessibleDescription("This name is taken.");

    await userEvent.keyboard("s");

    await expect.element(input).not.toHaveAttribute("aria-invalid", "true");
    expect(shown("This name is taken.")).toStrictEqual([]);
  });

  it("says the refusal of the field Enter was pressed in", async () => {
    expect.hasAssertions();

    const onSubmit = vi
      .fn<() => Promise<void>>()
      .mockRejectedValue(new FieldRefusedError("name", "This name is taken."));

    await render(<NameForm onSubmit={onSubmit} />);
    const input = page.getByRole("textbox", { name: "Name" });

    await input.fill("Ada");
    await userEvent.keyboard("{Enter}");

    await expect.element(page.getByRole("status")).toHaveTextContent("This name is taken.");
    await expect.element(input).toHaveFocus();
  });

  it("shows an issue of the form itself, and says it at each submit", async () => {
    expect.hasAssertions();

    const onSubmit = vi.fn<() => void>();
    await render(<PasswordsForm onSubmit={onSubmit} />);
    const save = page.getByRole("button", { name: "Save" });
    const said = announcements();

    await page.getByRole("textbox", { name: "Password" }).fill("secret");
    await save.click();
    await expect.poll(() => said).toEqual(["Passwords must match"]);
    await save.click();
    await expect.poll(() => said).toEqual(["Passwords must match", "", "Passwords must match"]);

    expect(shown("Passwords must match")).toHaveLength(1);
    // Not an alert: it comes and goes while the user types the confirmation.
    expect(page.getByRole("alert").elements()).toStrictEqual([]);
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("does not say an error again when the form is reset to the values it was about", async () => {
    expect.hasAssertions();

    // The default values are invalid, and a reset brings back those very values.
    await render(<PasswordsForm password="secret" />);
    const password = page.getByRole("textbox", { name: "Password" });
    const said = announcements();

    await userEvent.type(password, "{Enter}");
    await expect.poll(() => said).toEqual(["Passwords must match"]);
    await userEvent.keyboard("!");
    await page.getByRole("button", { name: "Clear" }).click();

    await expect.element(password).toHaveValue("secret");
    expect(said).toStrictEqual(["Passwords must match", ""]);
  });

  it("says nothing after a success, even when the form became invalid during the request", async () => {
    expect.hasAssertions();

    const response: PromiseWithResolvers<void> = Promise.withResolvers();
    await render(
      <PasswordsForm
        onSubmit={async () => {
          await response.promise;
        }}
      />,
    );
    const said = announcements();

    await page.getByRole("button", { name: "Save" }).click();
    await page.getByRole("textbox", { name: "Password" }).fill("a");
    response.resolve();

    await expect
      .element(page.getByRole("button", { name: "Save" }))
      .not.toHaveAttribute("aria-disabled");
    expect(said).toStrictEqual([]);
    await expect.element(page.getByRole("textbox", { name: "Password" })).toHaveFocus();
  });

  it("drops the message of a SubmitFailedError on the next edit", async () => {
    expect.hasAssertions();

    const onSubmit = vi
      .fn<() => Promise<void>>()
      .mockRejectedValue(new SubmitFailedError("Could not save"));

    await render(<PasswordsForm onSubmit={onSubmit} />);

    await page.getByRole("button", { name: "Save" }).click();
    await expect.poll(() => shown("Could not save")).toHaveLength(1);

    await page.getByRole("textbox", { name: "Password" }).fill("s");
    await expect.poll(() => page.getByText("Could not save").elements()).toEqual([]);
  });

  it("reports any other error thrown by onSubmit", async () => {
    expect.hasAssertions();

    const reportError = vi.fn<typeof globalThis.reportError>();
    vi.stubGlobal("reportError", reportError);
    onTestFinished(() => {
      vi.unstubAllGlobals();
    });
    const bug = new TypeError("bug");
    await render(<PasswordsForm onSubmit={vi.fn<() => Promise<void>>().mockRejectedValue(bug)} />);

    await page.getByRole("button", { name: "Save" }).click();

    await expect.poll(() => reportError).toHaveBeenCalledWith(bug);
    expect(page.getByText("bug").elements()).toStrictEqual([]);
  });
});
