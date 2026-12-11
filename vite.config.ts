import { defineConfig } from "vitest/config";

export default defineConfig({
  root: "app",
  publicDir: "public",
  build: { outDir: "../dist", emptyOutDir: true },
  server: { proxy: { "/api": "http://localhost:8787" } },
  test: {
    root: ".",
    include: ["app/src/**/*.test.ts", "api/src/**/*.test.ts"],
  },
});
