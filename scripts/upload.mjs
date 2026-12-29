#!/usr/bin/env node
// Internal phase of the root release. Never an alternate unchecked deploy gate.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { spawnSync } from "node:child_process";
import {
  ROOT,
  STATE,
  PRODUCTION_CONFIG,
  artifactFingerprint,
  loadInfrastructure,
  resolvedConfig,
  sourceFingerprint,
} from "./cloudflare/config.mjs";
import { wranglerCommand } from "./cloudflare/commands.mjs";
import { Cloudflare } from "./cloudflare/client.mjs";
import { inventory, validateInventory } from "./cloudflare/inventory.mjs";
import { legacyLayout } from "./cloudflare/migration.mjs";
import { checkSecrets } from "./cloudflare/release.mjs";

const directory = process.argv[2];
try {
  if (!process.env.AMA_VERIFIED_DEPLOYMENT || !["api", "gest", "project"].includes(directory))
    throw new Error(
      "Use the root npm run deploy; internal uploads require a verified release session",
    );
  const ticket = JSON.parse(readFileSync(resolve(STATE, "upload.json"), "utf8"));
  if (
    ticket.session !== process.env.AMA_VERIFIED_DEPLOYMENT ||
    !ticket.allowed.includes(directory) ||
    Date.now() - ticket.createdAt > 30 * 60_000 ||
    ticket.createdAt > Date.now() ||
    ticket.source !== sourceFingerprint() ||
    ticket.artifacts !== artifactFingerprint()
  )
    throw new Error("The verified upload session is stale or does not authorize this phase");
  process.kill(ticket.parent, 0);
  if (!process.env.CLOUDFLARE_API_TOKEN || process.env.CLOUDFLARE_ACCOUNT_ID !== ticket.account)
    throw new Error("The upload must use the root release's verified Wrangler account/session");
  const infra = loadInfrastructure();
  const cf = await Cloudflare.connect(infra);
  const state = validateInventory(
    infra,
    await inventory(cf, infra),
    ticket.migrate ? legacyLayout(infra) : undefined,
  );
  if (
    state.databases.find((db) => db.name === infra.model.api.requests_database)?.uuid !==
      ticket.database ||
    state.widgets.find((widget) => widget.name === infra.model.turnstile.name)?.sitekey !==
      ticket.sitekey
  )
    throw new Error("Resource identity changed before upload; no domain overwrite is allowed");
  await checkSecrets(cf, infra);
  const cwd = resolve(ROOT, directory);
  let args;
  if (directory === "api") {
    const config = JSON.parse(readFileSync(PRODUCTION_CONFIG, "utf8"));
    if (JSON.stringify(config) !== JSON.stringify(resolvedConfig(infra, ticket.database)))
      throw new Error("The resolved production Worker configuration changed after verification");
    args = ["deploy", "--keep-vars", "--config", PRODUCTION_CONFIG];
  } else {
    if (!infra.model.clients.some((client) => client.directory === directory))
      throw new Error("Unknown static Worker upload target");
    args = ["deploy", "--config", resolve(cwd, "wrangler.jsonc")];
  }
  const command = wranglerCommand(directory, args);
  const result = spawnSync(process.execPath, [command.executable, ...command.args], {
    cwd: command.cwd,
    stdio: "inherit",
    env: { ...process.env, WRANGLER_SEND_METRICS: "false" },
  });
  if (result.status !== 0)
    throw new Error(`${directory}: upload failed; inspect the remote state before retrying`);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
