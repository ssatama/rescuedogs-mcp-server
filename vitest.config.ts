import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    globals: true,
    environment: "node",
    // Contract tests hit the live API; run them via `npm run test:contract`.
    exclude: ["node_modules/**", "dist/**", "tests/contract/**"],
  },
});
