#!/usr/bin/env node
import { resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { connectCloudflare } from "./cloudflare/token.mjs";
import { ROOT, loadInfrastructure } from "./cloudflare/config.mjs";
import { inventory, provisionPlan, validateInventory } from "./cloudflare/inventory.mjs";
import { smokeAPI, smokeClients } from "./cloudflare/release.mjs";
import { resolveLocalBin } from "./local-bin.mjs";
import { bookmarkDatabase, provision, migrateDatabases } from "./cloudflare/provision.mjs";

export function runVP(args, env = process.env) {
  const result = spawnSync(process.execPath, [resolveLocalBin("vite-plus", "vp", ROOT), ...args], {
    cwd: ROOT,
    stdio: "inherit",
    env,
  });
  if (result.status !== 0) throw new Error(`Vite+ task failed: ${args.join(" ")}`);
}
/** Plain vars added in the dashboard: re-declared on upload so the deploy keeps them. */
export async function dashboardVars(cf, infra) {
  const settings = await cf.get(
    cf.accountPath(`/workers/scripts/${infra.model.api.name}/settings`),
    { allow404: true },
  );
  return Object.fromEntries(
    (settings?.bindings ?? [])
      .filter((binding) => ["plain_text", "json"].includes(binding.type))
      .filter((binding) => !binding.name.startsWith("LOCAL_"))
      .map((binding) => [binding.name, binding.type === "json" ? binding.json : binding.text]),
  );
}
export async function prepare(cf, infra) {
  const state = validateInventory(infra, await inventory(cf, infra));
  if (provisionPlan(infra, state).length)
    throw new Error("Infrastructure is missing. Run infra:apply first.");
  const database = state.databases.find((db) => db.name === infra.model.api.database.name);
  const widget = state.widgets.find((widget) => widget.name === infra.model.turnstile.name);
  return { database, widget };
}

async function main(argv = process.argv.slice(2)) {
  const [command, ...flags] = argv;
  const commands = ["inspect", "provision", "migrate", "bookmark", "smoke"];
  if (!commands.includes(command) || flags.some((flag) => flag !== "--apply"))
    throw new Error("Use inspect, provision, migrate, bookmark or smoke with documented flags");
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
  const cf = await connectCloudflare(infra);
  if (command === "inspect") {
    const state = validateInventory(infra, await inventory(cf, infra));
    console.log(`Account ${state.account}; active zone ${state.zone.name}; one ama database.`);
    const plan = provisionPlan(infra, state);
    for (const step of plan)
      console.log(
        step.widget
          ? `CREATE if absent: Turnstile ${step.widget.name}`
          : step.database
            ? `CREATE if absent: D1 database ${step.database}`
            : `CREATE if absent: queue ${step.queue}`,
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
    await provision(cf, infra);
    console.log(
      "Infrastructure ready. Existing secrets, databases and domains preserved; no app upload or D1 migration.",
    );
    return;
  }
  if (command === "bookmark") {
    const { database } = await prepare(cf, infra);
    await bookmarkDatabase(cf, database);
    return;
  }
  if (command === "migrate") {
    const { database } = await prepare(cf, infra);
    await migrateDatabases(cf, infra, database);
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
