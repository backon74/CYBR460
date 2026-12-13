import { defineConfig } from "vitest/config";
import path from "node:path";

export default defineConfig({
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "src"),
      "server-only": path.resolve(__dirname, "tests/empty.ts"),
    },
  },
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
    testTimeout: 30000,
    hookTimeout: 120000,
    fileParallelism: false,
    env: { DEMO_MFA_BYPASS: "on", PGLITE_DIR: "memory", IDP_BASE_URL: "http://idp.test", DEMO_PASSWORD: "Test-Password-460!", APP_MASTER_SECRET: "a".repeat(64) },
    reporters: ["default", "junit"],
    outputFile: { junit: "evidence/junit.xml" },
  },
});
