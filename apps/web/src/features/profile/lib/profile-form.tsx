import type { ReactElement } from "react";
import { countryCodes, Profile } from "@quack/contracts/identity/profile";
import { User } from "@quack/contracts/identity/user";
import { schemaFormOptions } from "@quack/form/schema-form-options";
import { orSubmitFailed } from "@quack/form/submit-failed";
import { useAppForm } from "@quack/form/use-app-form";
import {
  SettingsCard,
  SettingsCardFooter,
  SettingsRowControl,
  SettingsRowText,
} from "@quack/ui/components/settings-card";
import { useMutation } from "@tanstack/react-query";
import { Schema } from "effect";

import { useUpdateCurrentUser } from "#/features/identity/index.ts";
import { ProfileDraft, profileDraftOf } from "#/features/profile/lib/profile-draft.ts";
import { teamOptions, UserAvatar } from "#/features/users/index.ts";
import { api } from "#/lib/api.ts";

const decodeProfileDraft = Schema.decodeSync(ProfileDraft);
const encodeUser = Schema.encodeSync(User);
const regionNames = new Intl.DisplayNames(["en"], { type: "region" });

function countryName(code: string): string {
  return regionNames.of(code) ?? code;
}

const countryOptions = countryCodes
  .toSorted((first, second) => countryName(first).localeCompare(countryName(second), "en"))
  .map((code) => ({ label: countryName(code), value: code }));

export function ProfileForm({
  currentUser,
}: Readonly<{ currentUser: typeof User.Encoded }>): ReactElement {
  const updateCurrentUser = useUpdateCurrentUser();
  const updateProfile = useMutation(api.users.updateProfile.mutationOptions());

  const form = useAppForm({
    ...schemaFormOptions(ProfileDraft, profileDraftOf(currentUser.profile)),
    onSubmit: async ({ value, formApi }) => {
      const payload = Profile.make(decodeProfileDraft(value));

      const user = await orSubmitFailed(
        updateProfile.mutateAsync({ payload }),
        "Could not save the profile. Try again.",
      );

      // The values as the API stored them; the defaults stay those of the Current User, which follows.
      formApi.reset(profileDraftOf(encodeUser(user).profile), { keepDefaultValues: true });
      await updateCurrentUser(user);
    },
  });

  return (
    <form.AppForm>
      <form.Root className="flex flex-col gap-3">
        <SettingsCard>
          <form.AppField name="firstName">
            {(field) => (
              <field.Root>
                <SettingsRowText>
                  <field.Label>First name</field.Label>
                </SettingsRowText>
                <SettingsRowControl>
                  <field.Text autoComplete="given-name" />
                </SettingsRowControl>
              </field.Root>
            )}
          </form.AppField>
          <form.AppField name="lastName">
            {(field) => (
              <field.Root>
                <SettingsRowText>
                  <field.Label>Last name</field.Label>
                </SettingsRowText>
                <SettingsRowControl>
                  <field.Text autoComplete="family-name" />
                </SettingsRowControl>
              </field.Root>
            )}
          </form.AppField>
          <form.AppField name="avatarUrl">
            {(field) => (
              <field.Root>
                <SettingsRowText>
                  <field.Label>Avatar</field.Label>
                  <field.Description>
                    Not available yet: for now, an avatar is drawn for you.
                  </field.Description>
                </SettingsRowText>
                <SettingsRowControl className="flex-row items-start">
                  <UserAvatar
                    user={{
                      id: currentUser.id,
                      profile: { avatarUrl: field.state.value.trim() || null },
                    }}
                  />
                  <div className="flex min-w-0 flex-1 flex-col gap-2">
                    <field.Text type="url" placeholder="https://" disabled />
                  </div>
                </SettingsRowControl>
              </field.Root>
            )}
          </form.AppField>
          <form.AppField name="jobTitle">
            {(field) => (
              <field.Root>
                <SettingsRowText>
                  <field.Label>Job title</field.Label>
                </SettingsRowText>
                <SettingsRowControl>
                  <field.Text autoComplete="organization-title" />
                </SettingsRowControl>
              </field.Root>
            )}
          </form.AppField>
          <form.AppField name="team">
            {(field) => (
              <field.Root>
                <SettingsRowText>
                  <field.Label>Team</field.Label>
                </SettingsRowText>
                <SettingsRowControl>
                  <field.Select
                    options={teamOptions}
                    placeholder="Choose a team"
                    noneLabel="No team"
                  />
                </SettingsRowControl>
              </field.Root>
            )}
          </form.AppField>
          <form.AppField name="country">
            {(field) => (
              <field.Root>
                <SettingsRowText>
                  <field.Label>Country</field.Label>
                </SettingsRowText>
                <SettingsRowControl>
                  <field.Combobox
                    options={countryOptions}
                    placeholder="Search a country"
                    empty="No country found."
                    clearable
                  />
                </SettingsRowControl>
              </field.Root>
            )}
          </form.AppField>
          <SettingsCardFooter>
            <form.Subscribe selector={(state) => state.isDirty}>
              {(edited) => (
                <output className="block mr-auto text-sm text-muted-foreground">
                  {updateProfile.isSuccess && !edited && "Profile saved"}
                </output>
              )}
            </form.Subscribe>
            <form.SubmitButton>Save</form.SubmitButton>
          </SettingsCardFooter>
        </SettingsCard>
      </form.Root>
    </form.AppForm>
  );
}
