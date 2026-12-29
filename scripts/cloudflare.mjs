#!/usr/bin/env node
import { resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { Cloudflare } from "./cloudflare/client.mjs";
import { ROOT, loadInfrastructure, writeProductionConfig } from "./cloudflare/config.mjs";
import { inventory, provisionPlan, validateInventory } from "./cloudflare/inventory.mjs";
import { smokeAPI, smokeClients } from "./cloudflare/release.mjs";
import { wranglerCommand } from "./cloudflare/commands.mjs";
import { resolveLocalBin } from "./local-bin.mjs";
import { provision, migrateDatabases } from "./cloudflare/provision.mjs";

export function runVP(args, env = process.env) {
  const result = spawnSync(process.execPath, [resolveLocalBin("vite-plus", "vp", ROOT), ...args], {
    cwd: ROOT,
    stdio: "inherit",
    env: { ...env, WRANGLER_SEND_METRICS: "false" },
  });
  if (result.status !== 0) throw new Error(`Vite+ task failed: ${args.join(" ")}`);
}
export function runWrangler(step, env = process.env) {
  const command = wranglerCommand(step.directory, step.args);
  const result = spawnSync(process.execPath, [command.executable, ...command.args], {
    cwd: command.cwd,
    stdio: "inherit",
    env: { ...env, WRANGLER_SEND_METRICS: "false" },
  });
  if (result.status !== 0) throw new Error(`Wrangler failed in ${step.directory}`);
}
export async function prepare(cf, infra) {
  const state = validateInventory(infra, await inventory(cf, infra));
  if (provisionPlan(infra, state).length)
    throw new Error("Infrastructure is missing. Run infra:apply first.");
  const database = state.databases.find((db) => db.name === infra.model.api.database.name);
  writeProductionConfig(infra, database.uuid);
  const widget = state.widgets.find((widget) => widget.name === infra.model.turnstile.name);
  return { database, widget };
}

async function main(argv = process.argv.slice(2)) {
  const [command, ...flags] = argv;
  const commands = ["inspect", "provision", "migrate", "smoke"];
  if (!commands.includes(command) || flags.some((flag) => flag !== "--apply"))
    throw new Error("Use inspect, provision, migrate or smoke with documented flags");
  const infra = loadInfrastructure();
  if (command === "smoke") {
    await smokeAPI(infra);
    await smokeClients(infra);
    return;
  }
  const mutating = command === "provision" || command === "migrate";
  if (mutating && !flags.includes("--apply"))
    throw new Error("Remote changes require --apply; use infra:inspect first");
  if (mutating) runVP(["run", "verify"]);
  const cf = await Cloudflare.connect(infra);
  if (command === "inspect") {
    const state = validateInventory(infra, await inventory(cf, infra));
    console.log(`Account ${state.account}; active zone ${state.zone.name}; one ama database.`);
    const plan = provisionPlan(infra, state);
    for (const step of plan)
      console.log(
        step.widget
          ? `CREATE if absent: Turnstile ${step.widget.name}`
          : `CREATE if absent: (cd ${step.directory} && wrangler ${step.args.join(" ")})`,
      );
    if (!plan.length)
      console.log(
        "Declared D1, queues and production Turnstile exist; Workers are created/updated by deployment.",
      );
    const widget = state.widgets.find((widget) => widget.name === infra.model.turnstile.name);
    if (widget)
      console.log(
        `Production Turnstile public site key: ${widget.sitekey}; deployment installs the matching secret.`,
      );
    for (const worker of [infra.model.api, ...infra.model.clients])
      console.log(
        `${worker.hostname}: ${state.domains.find((domain) => domain.hostname === worker.hostname)?.service ?? "not attached"} -> expected ${worker.name}`,
      );
    return;
  }
  if (command === "provision") {
    await provision(cf, infra, runWrangler);
    console.log(
      "Infrastructure ready; production config written. Existing secrets, databases and domains preserved; no app upload or D1 migration.",
    );
    return;
  }
  if (command === "migrate") {
    const { database } = await prepare(cf, infra);
    await migrateDatabases(cf, infra, database, runWrangler);
    console.log("Remote migrations verified; no app upload or routing changes.");
    return;
  }
  throw new Error(`Unhandled command: ${command}`);
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href)
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
