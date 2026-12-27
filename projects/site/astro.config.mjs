import { defineConfig } from "astro/config";

export default defineConfig({
  site: "https://projects.associazionesportivaama.org",
  // Local dev only: forward form posts to the Hono Worker (projects/api).
  vite: {
    server: {
      proxy: {
        "/api": "http://127.0.0.1:8787",
      },
    },
  },
});
