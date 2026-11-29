import { defineConfig } from "vite-plus";

const { CI = "" } = process.env;

export default defineConfig({
  test: {
    allowOnly: CI === "",
    environment: "node",
    include: ["src/**/*.test.ts"],
    retry: 0,
    sequence: { shuffle: true },
  },
});
