import { defineConfig } from "vite-plus";

export default defineConfig({
  test: {
    allowOnly: (process.env.CI ?? "") === "",
    environment: "node",
    include: ["src/**/*.test.ts"],
    retry: 0,
    sequence: { shuffle: true },
  },
});
