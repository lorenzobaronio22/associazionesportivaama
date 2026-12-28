#!/usr/bin/env node
// Offline client deployment gate: use the workspace's installed Wrangler only.
import { resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { ROOT, loadInfrastructure } from "./cloudflare/config.mjs";
import { resolveLocalBin } from "./local-bin.mjs";

try {
  const directory = process.argv[2];
  const infra = loadInfrastructure();
  if (!infra.model.clients.some((client) => client.directory === directory))
    throw new Error("Expected a static client workspace");
  const cwd = resolve(ROOT, directory);
  const result = spawnSync(
    process.execPath,
    [
      resolveLocalBin("wrangler", "wrangler", cwd),
      "deploy",
      "--dry-run",
      "--config",
      resolve(cwd, "wrangler.jsonc"),
      "--outdir",
      "node_modules/.tmp/assets",
    ],
    {
      cwd,
      stdio: "inherit",
      env: {
        ...process.env,
        WRANGLER_SEND_METRICS: "false",
        WRANGLER_HIDE_BANNER: "true",
        CLOUDFLARE_API_TOKEN: "",
        CLOUDFLARE_ACCOUNT_ID: "",
      },
    },
  );
  process.exitCode = result.status ?? 1;
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
