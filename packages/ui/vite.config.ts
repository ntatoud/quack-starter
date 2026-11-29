import tailwindcss from "@tailwindcss/vite";
import viteReact from "@vitejs/plugin-react";
import { defineConfig } from "vite-plus";
import { playwright } from "vite-plus/test/browser-playwright";

export default defineConfig({
  // Sizes, focus rings, and `sr-only` come from the theme. The tests run the components as the web app compiles them.
  plugins: [tailwindcss(), viteReact({ compiler: true })],
  test: {
    browser: {
      enabled: true,
      headless: true,
      instances: [{ browser: "chromium" }],
      provider: playwright(),
    },
    // Only one page of a browser has the focus: the keystrokes of a file running in parallel go to another.
    fileParallelism: false,
    include: ["src/**/*.test.{ts,tsx}"],
    retry: 0,
    sequence: { shuffle: true },
    setupFiles: ["src/styles/globals.css", "src/testing/setup.ts"],
  },
});
