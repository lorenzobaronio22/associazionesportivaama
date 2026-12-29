#!/usr/bin/env node
// Offline client deployment gate: use the workspace's installed cf only.
import { runCF } from "./cloudflare/cli.mjs";
import { loadInfrastructure } from "./cloudflare/config.mjs";

try {
  const directory = process.argv[2];
  const infra = loadInfrastructure();
  if (!infra.model.clients.some((client) => client.directory === directory))
    throw new Error("Expected a static client workspace");
  runCF(directory, ["deploy", "./dist", "--dry-run"], {
    ...process.env,
    CLOUDFLARE_API_TOKEN: "",
    CLOUDFLARE_ACCOUNT_ID: "",
  });
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
