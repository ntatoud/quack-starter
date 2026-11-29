import { Context } from "effect";

import type { User } from "#/identity/user.ts";

export class CurrentUser extends Context.Service<CurrentUser, User>()(
  "@quack/contracts/identity/CurrentUser",
) {}
