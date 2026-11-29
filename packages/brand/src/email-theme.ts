// Mail clients read no CSS variable and no `oklch`: these are the light values of `theme.css`, in hex and pixels.
// A change of the theme there is made here too.
// `--radius`, in pixels at 16 to the rem.
const radius = 4;

export const emailTheme = {
  colors: {
    background: "#ffffff",
    border: "#e5e5e5",
    foreground: "#0a0a0a",
    muted: "#f5f5f5",
    "muted-foreground": "#737373",
    primary: "#2e2e2e",
    "primary-foreground": "#fafafa",
  },
  // The scale `@quack/ui/globals.css` draws from `--radius`.
  radii: { lg: `${radius}px`, md: `${radius * 0.8}px`, xl: `${radius * 1.4}px` },
} as const;
