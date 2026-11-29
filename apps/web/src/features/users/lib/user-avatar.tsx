import type { User } from "@quack/contracts/identity/user";
import { Avatar, AvatarFallback, AvatarImage } from "@quack/ui/components/avatar";
import BoringAvatar from "boring-avatars";
import type { ComponentProps, ReactElement } from "react";

const avatarColors = ["#7c3aed", "#ddd6fe"];

export type UserAvatarProps = Readonly<
  {
    user: Pick<typeof User.Encoded, "id"> & {
      readonly profile: { readonly avatarUrl: string | null } | null;
    };
  } & Pick<ComponentProps<typeof Avatar>, "className" | "size">
>;

export function UserAvatar({ user, className, size = "default" }: UserAvatarProps): ReactElement {
  const avatarUrl = user.profile?.avatarUrl ?? "";

  return (
    <Avatar className={className} size={size}>
      {avatarUrl !== "" && <AvatarImage src={avatarUrl} alt="" />}
      <AvatarFallback aria-hidden="true" className="overflow-hidden">
        {/* `size-full!` beats the sidebar button, which sizes every svg inside it as an icon. */}
        <BoringAvatar
          name={user.id}
          variant="beam"
          colors={avatarColors}
          square
          className="size-full!"
        />
      </AvatarFallback>
    </Avatar>
  );
}
