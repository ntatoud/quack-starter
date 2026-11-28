/** Who the Current User is, how one signs in and out, and the pages of the visitors: depends on `users` and `layout`. */
export {
  currentUserQueryOptions,
  setCurrentUserData,
  useSetCurrentUser,
  useUpdateCurrentUser,
} from "#/features/identity/lib/current-user.ts";

export { isAdmin } from "#/features/identity/lib/is-admin.ts";

export { redirectTarget, signInLocation } from "#/features/identity/lib/redirect-target.ts";

export { UserMenu } from "#/features/identity/lib/user-menu.tsx";

export { SignOutButton } from "#/features/identity/lib/sign-out-button.tsx";

export { signOutFailed, signOutLabel, useSignOut } from "#/features/identity/lib/use-sign-out.ts";

export { GuestCard } from "#/features/identity/lib/guest-card.tsx";

export { CurrentPasswordRow } from "#/features/identity/lib/current-password-row.tsx";

export { tooManyAttemptsMessage } from "#/features/identity/lib/too-many-attempts-message.ts";

export { SignInSearch } from "#/features/identity/lib/sign-in-search.ts";

export { SignInPage } from "#/features/identity/lib/sign-in-page.tsx";

export { SignUpPage } from "#/features/identity/lib/sign-up-page.tsx";

export { PasswordResetRequestPage } from "#/features/identity/lib/password-reset-request-page.tsx";

export { ResetPasswordSearch } from "#/features/identity/lib/reset-password-search.ts";

export { ResetPasswordPage } from "#/features/identity/lib/reset-password-page.tsx";
