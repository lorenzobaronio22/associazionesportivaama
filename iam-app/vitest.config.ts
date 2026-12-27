import { defineConfig } from "vitest/config";

/**
 * Standalone on purpose: the domain tests are plain node tests and must not
 * load the Cloudflare, React or Tailwind plugins from vite.config.ts.
 */
export default defineConfig({
  test: {
    include: ["worker/**/*.test.ts"],
    environment: "node",
  },
});
