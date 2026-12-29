// Static assets only. All API, auth, MCP and database logic lives in ../api.
// Cloudflare manages this Custom Domain's DNS and certificate; no CNAME is needed.
import { defineConfig } from "cf/config";

export default defineConfig({
  worker: {
    name: "ama-gest",
    compatibilityDate: "2026-11-28",
    workersDev: false,
    domains: ["gest.associazionesportivaama.org"],
    assets: { notFoundHandling: "single-page-application" },
  },
});
