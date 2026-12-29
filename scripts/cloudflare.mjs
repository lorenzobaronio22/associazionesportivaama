#!/usr/bin/env node
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { Cloudflare } from "./cloudflare/client.mjs";
import {
  DATA_MIGRATION,
  DATA_RECEIPT,
  PRODUCTION_CONFIG,
  ROOT,
  STATE,
  loadInfrastructure,
  resolvedConfig,
  sourceFingerprint,
  writeProductionConfig,
} from "./cloudflare/config.mjs";
import { inventory, provisionPlan, validateInventory } from "./cloudflare/inventory.mjs";
import { smokeAPI, smokeClients } from "./cloudflare/release.mjs";
import {
  deleteLegacyData,
  detachAndDeleteLegacyWorkers,
  verifyDatabaseCounts,
  verifyLegacySnapshotCounts,
} from "./cloudflare/migration.mjs";
import { acquireLock } from "./cloudflare/lock.mjs";
import { wranglerCommand } from "./cloudflare/commands.mjs";
import { resolveLocalBin } from "./local-bin.mjs";
import { provision, migrateDatabases } from "./cloudflare/provision.mjs";

export function store(path, value) {
  if (!path.startsWith(`${STATE}/`) || !path.endsWith(".json"))
    throw new Error("Deployment state must stay under .verification/deployment");
  mkdirSync(STATE, { recursive: true });
  const temporary = `${path}.${process.pid}.tmp`;
  writeFileSync(temporary, `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600 });
  renameSync(temporary, path);
}
export function runVP(args, env = process.env) {
  const result = spawnSync(process.execPath, [resolveLocalBin("vite-plus", "vp", ROOT), ...args], {
    cwd: ROOT,
    stdio: "inherit",
    env: { ...env, WRANGLER_SEND_METRICS: "false" },
  });
  if (result.status !== 0)
    throw new Error(
      `Vite+ task failed: ${args.join(" ")}. Earlier uploads may have succeeded; inspect before retrying.`,
    );
}
export function runWrangler(step, env = process.env) {
  const command = wranglerCommand(step.directory, step.args);
  const result = spawnSync(process.execPath, [command.executable, ...command.args], {
    cwd: command.cwd,
    stdio: "inherit",
    env: { ...env, WRANGLER_SEND_METRICS: "false" },
  });
  if (result.status !== 0)
    throw new Error(
      `Wrangler failed in ${step.directory}; inspect the remote state before retrying.`,
    );
}
export function printPlan(infra) {
  const { model } = infra;
  console.log(`Zone: ${model.zone}; account discovered from Wrangler login.`);
  console.log(
    `Provision if absent: (cd api && wrangler d1 create ${model.api.database.name}); queues ${model.api.queues.join(", ")}; managed Turnstile ${model.turnstile.name}.`,
  );
  console.log(
    `One API Worker ${model.api.name}: (cd api/.wrangler/production && wrangler deploy --keep-vars --config wrangler.json) -> ${model.api.hostname}`,
  );
  for (const client of model.clients)
    console.log(
      `${client.directory === "gest" ? "Gest" : "Project"} assets: (cd ${client.directory} && wrangler deploy) -> ${client.name} / ${client.hostname}`,
    );
  console.log(
    `One D1 database ${model.api.database.name}; form_requests is a table in it. All three Workers use Wrangler-managed Custom Domains; no CNAMEs or Pages.`,
  );
  console.log(
    `Legacy cleanup (separate confirmations): retire old Workers ${model.legacy.workers.join(", ")}, then old D1/queues after a verified data migration receipt.`,
  );
  console.log(
    "First migration: fresh legacy snapshots -> prepare/import into ama -> deploy new Workers -> verify data/users/forms -> delete legacy data.",
  );
}
export async function prepare(cf, infra, { permitLegacy = false } = {}) {
  const state = validateInventory(infra, await inventory(cf, infra), { permitLegacy });
  if (provisionPlan(infra, state).length)
    throw new Error(
      "Infrastructure is missing. Run infra:inspect, then the explicit infra:apply stage first.",
    );
  const database = state.databases.find((db) => db.name === infra.model.api.database.name);
  writeProductionConfig(infra, database.uuid);
  const widget = state.widgets.find((widget) => widget.name === infra.model.turnstile.name);
  return { state, database, widget };
}

async function main(argv = process.argv.slice(2)) {
  const [command = "plan", ...flags] = argv;
  const commands = [
    "plan",
    "inspect",
    "provision",
    "migrate",
    "import-data",
    "retire-workers",
    "retire-data",
    "smoke",
  ];
  const allowedFlags = [
    "--apply",
    "--confirm=retire-legacy-workers",
    "--confirm=delete-legacy-data",
  ];
  if (!commands.includes(command) || flags.some((flag) => !allowedFlags.includes(flag)))
    throw new Error(
      "Use plan, inspect, provision, migrate, import-data, retire-workers, retire-data or smoke with documented flags",
    );
  const infra = loadInfrastructure();
  if (command === "plan") {
    printPlan(infra);
    return;
  }
  const mutating = ["provision", "migrate", "import-data", "retire-workers", "retire-data"];
  if (mutating.includes(command) && !flags.includes("--apply"))
    throw new Error("Remote changes require --apply; use infra:inspect first");
  if (command === "retire-workers" && !flags.includes("--confirm=retire-legacy-workers"))
    throw new Error(
      "Legacy Worker retirement requires --confirm=retire-legacy-workers; databases and queues are not deleted",
    );
  if (command === "retire-data" && !flags.includes("--confirm=delete-legacy-data"))
    throw new Error(
      "Legacy data deletion requires --confirm=delete-legacy-data after verifying the new release and data migration receipt",
    );
  if (["provision", "migrate", "import-data"].includes(command))
    runVP(["run", "--filter", infra.model.api.package, "verify"]);
  const cf = await Cloudflare.connect(infra);
  const unlock = mutating.includes(command) ? acquireLock(command) : () => {};
  try {
    if (command === "smoke") {
      await smokeAPI(infra);
      await smokeClients(infra);
      return;
    }
    if (command === "retire-workers") {
      const state = await inventory(cf, infra);
      const removed = await detachAndDeleteLegacyWorkers(cf, infra, state, runWrangler);
      if (!removed.workers.length && !removed.domains.length && !removed.routes.length)
        console.log("No legacy Workers, domains or routes remain.");
      else
        console.log(
          `Retired legacy Workers: ${removed.workers.join(", ") || "none"}. Detached domains: ${removed.domains.join(", ") || "none"}. Removed routes: ${removed.routes.join(", ") || "none"}. Legacy databases and queues were kept.`,
        );
      return;
    }
    if (command === "retire-data") {
      const state = await inventory(cf, infra);
      if (!existsSync(DATA_RECEIPT))
        throw new Error(
          "Missing verified data migration receipt; run infra:import-data after reviewing the snapshot first",
        );
      const receipt = JSON.parse(readFileSync(DATA_RECEIPT, "utf8"));
      const removed = await deleteLegacyData(cf, infra, state, receipt);
      console.log(
        `Deleted legacy databases: ${removed.databases.join(", ") || "none"}. Deleted legacy queues: ${removed.queues.join(", ") || "none"}. The ama database and new queues were kept.`,
      );
      return;
    }
    if (command === "import-data") {
      const legacy = infra.model.legacy;
      const raw = await inventory(cf, infra);
      if (
        raw.workers.some((worker) => legacy.workers.includes(worker.id)) ||
        raw.domains.some((domain) => legacy.workers.includes(domain.service)) ||
        raw.routes.some((route) => legacy.workers.includes(route.script))
      )
        throw new Error(
          "Legacy Workers or routing are still active. Retire them before importing so no write arrives after the snapshot.",
        );
      const { state, database } = await prepare(cf, infra);
      const sqlPath = resolve(DATA_MIGRATION, "import.sql");
      const manifestPath = resolve(DATA_MIGRATION, "manifest.json");
      if (!existsSync(sqlPath) || !existsSync(manifestPath))
        throw new Error("Run `npm run infra:prepare-data` with both legacy snapshots first");
      const sql = readFileSync(sqlPath, "utf8");
      const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
      const sqlSha = createHash("sha256").update(sql).digest("hex");
      if (manifest.version !== 1 || manifest.sqlSha256 !== sqlSha)
        throw new Error("Prepared migration SQL does not match its manifest hash; prepare it again");
      const config = JSON.parse(readFileSync(PRODUCTION_CONFIG, "utf8"));
      if (JSON.stringify(config) !== JSON.stringify(resolvedConfig(infra, database.uuid)))
        throw new Error("The resolved production Worker configuration changed before import");
      const legacyIds = await verifyLegacySnapshotCounts(cf, infra, state, manifest.counts);
      await migrateDatabases(cf, infra, database, runWrangler);
      runWrangler(
        {
          directory: "api",
          args: [
            "d1",
            "execute",
            infra.model.api.database.name,
            "--remote",
            "--yes",
            "--file",
            sqlPath,
            "--config",
            PRODUCTION_CONFIG,
          ],
        },
        cf.deploymentEnv(),
      );
      const counts = await verifyDatabaseCounts(cf, database.uuid, manifest.counts);
      store(DATA_RECEIPT, {
        version: 1,
        verified: true,
        account: cf.account,
        zone: state.zone.id,
        database: database.uuid,
        legacy: legacyIds,
        source: manifest.source,
        counts,
        at: new Date().toISOString(),
      });
      console.log(`Imported and verified ${sqlPath}; row counts match the fresh legacy snapshots.`);
      return;
    }
    const state = validateInventory(infra, await inventory(cf, infra), { permitLegacy: true });
    if (command === "inspect") {
      console.log(
        `Account ${state.account}; active zone ${state.zone.name}; one ama database strategy verified.`,
      );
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
          `Production Turnstile public site key: ${widget.sitekey}; IaC installs the matching secret.`,
        );
      for (const worker of [infra.model.api, ...infra.model.clients])
        console.log(
          `${worker.hostname}: ${state.domains.find((domain) => domain.hostname === worker.hostname)?.service ?? "not attached"} -> expected ${worker.name}`,
        );
      const legacy = infra.model.legacy;
      console.log(
        `Legacy present: workers ${legacy.workers.filter((name) => state.workers.some((worker) => worker.id === name)).join(", ") || "none"}; databases ${legacy.databases.filter((name) => state.databases.some((db) => db.name === name)).join(", ") || "none"}; queues ${legacy.queues.filter((name) => state.queues.some((queue) => queue.queue_name === name)).join(", ") || "none"}.`,
      );
      return;
    }
    if (command === "provision") {
      await provision(cf, infra, runWrangler);
      console.log(
        "Infrastructure ready; equal production config written. Existing secrets, databases and domains preserved; no app upload or D1 migration.",
      );
      return;
    }
    if (command === "migrate") {
      const { database } = await prepare(cf, infra, { permitLegacy: true });
      await migrateDatabases(cf, infra, database, runWrangler);
      console.log("Remote migrations verified; no app upload or routing changes.");
      return;
    }
    throw new Error(`Unhandled command: ${command}`);
  } finally {
    unlock();
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href)
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
