export function fullName(profile: {
  readonly firstName: string;
  readonly lastName: string;
}): string {
  return `${profile.firstName} ${profile.lastName}`;
}

/** How a User is named: their full name, or their email while they have no Profile. */
export function userLabel(user: {
  readonly email: string;
  readonly profile: { readonly firstName: string; readonly lastName: string } | null;
}): string {
  return user.profile === null ? user.email : fullName(user.profile);
}
