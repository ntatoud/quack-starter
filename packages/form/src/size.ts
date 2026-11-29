export type Size = "sm" | "md" | "lg";

export const textSize = { lg: "text-sm", md: "text-sm", sm: "text-[0.8rem]" } satisfies Record<
  Size,
  string
>;
