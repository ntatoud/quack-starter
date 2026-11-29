import { Schema } from "effect";

import { UserId } from "#/identity/user.ts";

export const UserNotFound = Schema.TaggedStruct("UserNotFound", {
  id: UserId,
});

export type UserNotFound = typeof UserNotFound.Type;

/** An Admin cannot suspend themself, nor change their own Role: they would lose the access to undo it. */
export const CannotChangeOwnAccess = Schema.TaggedStruct("CannotChangeOwnAccess", {});

export type CannotChangeOwnAccess = typeof CannotChangeOwnAccess.Type;

/** An Admin cannot delete themself: the last Admin could leave none. */
export const CannotDeleteSelf = Schema.TaggedStruct("CannotDeleteSelf", {});

export type CannotDeleteSelf = typeof CannotDeleteSelf.Type;

/** An invited User has not chosen a password yet: they cannot sign in, so their status has nothing to change. */
export const UserInvited = Schema.TaggedStruct("UserInvited", { id: UserId });

export type UserInvited = typeof UserInvited.Type;
