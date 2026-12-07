import { defineConfig } from "vitest/config";
import path from "node:path";

export default defineConfig({
  resolve: {
    alias: { "@": path.resolve(__dirname, "src") },
  },
  test: {
    environment: "node",
    include: ["src/**/*.test.ts", "prisma/**/*.test.ts", "electron/**/*.test.{ts,js}"],
    exclude: ["node_modules", ".next", "src/generated/**"],
    testTimeout: 20000,
  },
});
