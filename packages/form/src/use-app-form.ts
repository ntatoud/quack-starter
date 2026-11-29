import { createFormHook } from "@tanstack/react-form";

import { fieldContext, formContext } from "#/context.ts";
import { FormComboboxField } from "#/form-combobox-field.tsx";
import { FormDescription } from "#/form-description.tsx";
import { FormField } from "#/form-field.tsx";
import { Form } from "#/form.tsx";
import { FormLabel } from "#/form-label.tsx";
import { FormPasswordField } from "#/form-password-field.tsx";
import { FormSelectField } from "#/form-select-field.tsx";
import { FormSubmitButton } from "#/form-submit-button.tsx";
import { FormSwitchField } from "#/form-switch-field.tsx";
import { FormTextField } from "#/form-text-field.tsx";

const fieldComponents = {
  Combobox: FormComboboxField,
  Description: FormDescription,
  Label: FormLabel,
  Password: FormPasswordField,
  Root: FormField,
  Select: FormSelectField,
  Switch: FormSwitchField,
  Text: FormTextField,
};

/** What `field.` gives in the children of `form.AppField`, for a part of a form rendered by a component of its own. */
export type FieldComponents = typeof fieldComponents;

export const { useAppForm } = createFormHook({
  fieldComponents,
  fieldContext,
  formComponents: { Root: Form, SubmitButton: FormSubmitButton },
  formContext,
});
