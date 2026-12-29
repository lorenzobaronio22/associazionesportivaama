// Static Astro assets only. The registration API and email queue live in ../api.
// Cloudflare manages this Custom Domain's DNS and certificate; no CNAME is needed.
import { defineConfig } from "cf/config";

export default defineConfig({
  worker: {
    name: "ama-projects",
    compatibilityDate: "2026-11-28",
    workersDev: false,
    domains: ["projects.associazionesportivaama.org"],
    assets: { notFoundHandling: "404-page" },
  },
});
