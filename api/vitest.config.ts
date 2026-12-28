import { defineConfig } from "vite-plus/test/config";

/**
 * Standalone on purpose: the domain tests are plain node tests and must not
 * load the Cloudflare, React or Tailwind plugins from vite.config.ts.
 */
export default defineConfig({
  test: {
    include: ["worker/**/*.test.ts", "forms/src/**/*.test.ts", "src/**/*.test.ts"],
    environment: "node",
  },
});
