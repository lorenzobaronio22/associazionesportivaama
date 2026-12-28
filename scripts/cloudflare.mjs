#!/usr/bin/env node
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { Cloudflare } from "./cloudflare/client.mjs";
import {
  ROOT,
  STATE,
  loadInfrastructure,
  sourceFingerprint,
  writeProductionConfig,
} from "./cloudflare/config.mjs";
import { inventory, provisionPlan, validateInventory } from "./cloudflare/inventory.mjs";
import {
  activeRelease,
  checkMigrations,
  smokeAPI,
  smokeClients,
  validateReceipt,
} from "./cloudflare/release.mjs";
import { legacyLayout, retirementPlan } from "./cloudflare/migration.mjs";
import { acquireLock } from "./cloudflare/lock.mjs";
import { wranglerCommand } from "./cloudflare/commands.mjs";
import { resolveLocalBin } from "./local-bin.mjs";

export const RECEIPT = resolve(STATE, "release.json");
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
  console.log(`Account: explicit CLOUDFLARE_ACCOUNT_ID; zone: ${model.zone}`);
  console.log(
    `PRESERVE management D1 ${model.api.management_database.name} (${model.api.management_database.id}); never recreate/copy it.`,
  );
  console.log(`Provision if absent: (cd api && wrangler d1 create ${model.api.requests_database})`);
  for (const queue of model.api.queues)
    console.log(`Provision if absent: (cd api && wrangler queues create ${queue})`);
  console.log(
    `Provision if absent: managed Turnstile ${model.turnstile.name}; only its public site key is logged.`,
  );
  console.log(
    "infra:migrate: strict API checks, Time Travel bookmarks, append-only remote D1 migrations; never part of deploy/verify.",
  );
  console.log(
    `Manually stage ${model.api.required_secrets.join(", ")} on ${model.api.name}; reuse the previous auth secret exactly.`,
  );
  console.log(
    `Shared API: Vite+ (cd api/.wrangler/production && wrangler deploy --config wrangler.json) -> ${model.api.hostname}`,
  );
  for (const client of model.clients)
    console.log(
      `${client.directory === "gest" ? "Gest" : "Project"} assets: Vite+ (cd ${client.directory} && wrangler deploy) -> ${client.name} / ${client.hostname}`,
    );
  console.log(
    "All three Workers use Wrangler-managed Custom Domains. No CNAME creation, static client backend code or legacy redirects.",
  );
  console.log("deploy: strict Vite+ verify -> API upload/smoke -> static Worker uploads/smoke.");
  console.log(
    "deploy:migrate: additionally detach only the known previous routes/domains, immediately before each client upload. Requires an explicitly confirmed maintenance window.",
  );
  console.log(
    "infra:retire: separately confirmed removal of the three unused old Worker scripts after reference checks. Never deletes D1, queues or messages.",
  );
}
export async function prepare(cf, infra, { permitLegacy = false } = {}) {
  const state = validateInventory(
    infra,
    await inventory(cf, infra),
    permitLegacy ? legacyLayout(infra) : undefined,
  );
  if (provisionPlan(infra, state).length)
    throw new Error(
      "Infrastructure is missing. Run infra:inspect, then the explicit infra:apply stage first.",
    );
  const database = state.databases.find((db) => db.name === infra.model.api.requests_database);
  writeProductionConfig(infra, database.uuid);
  const widget = state.widgets.find((widget) => widget.name === infra.model.turnstile.name);
  return { state, database, widget };
}
export async function main(argv = process.argv.slice(2)) {
  const [command = "plan", ...flags] = argv;
  if (
    !["plan", "inspect", "provision", "migrate", "retire", "smoke"].includes(command) ||
    flags.some((flag) => !["--apply", "--confirm=retire-legacy-workers"].includes(flag))
  )
    throw new Error(
      "Use plan, inspect, provision, migrate, retire or smoke with the documented flags",
    );
  const infra = loadInfrastructure();
  if (command === "plan") {
    printPlan(infra);
    return;
  }
  if (["provision", "migrate", "retire"].includes(command) && !flags.includes("--apply"))
    throw new Error("Remote changes require --apply; use infra:inspect first");
  if (command === "retire" && !flags.includes("--confirm=retire-legacy-workers"))
    throw new Error(
      "Worker retirement requires --confirm=retire-legacy-workers after verifying the new release and reviewing all legacy references",
    );
  const cf = new Cloudflare();
  const unlock = ["provision", "migrate", "retire"].includes(command)
    ? acquireLock(command)
    : () => {};
  try {
    const state = validateInventory(
      infra,
      await inventory(cf, infra),
      command === "retire" ? undefined : legacyLayout(infra),
    );
    if (command === "inspect") {
      console.log(
        `Account ${state.account}; active zone ${state.zone.name}; management D1 identity verified.`,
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
          `Production Turnstile public site key: ${widget.sitekey}; retrieve its secret manually in Cloudflare.`,
        );
      for (const worker of [infra.model.api, ...infra.model.clients])
        console.log(
          `${worker.hostname}: ${state.domains.find((domain) => domain.hostname === worker.hostname)?.service ?? "not attached"} -> expected ${worker.name}`,
        );
      return;
    }
    if (command === "provision") {
      for (const step of provisionPlan(infra, state)) {
        if (step.widget) {
          const widget = await cf.mutate(
            "POST",
            cf.accountPath("/challenges/widgets"),
            step.widget,
          );
          console.log(
            `Created Turnstile; public site key: ${widget.sitekey}. Retrieve and stage its secret manually; it was not saved or logged.`,
          );
        } else runWrangler(step);
      }
      await prepare(cf, infra, { permitLegacy: true });
      console.log(
        "Infrastructure ready. No remote migrations, Worker secrets, deployments or routing were changed.",
      );
      return;
    }
    if (command === "migrate") {
      const { database } = await prepare(cf, infra, { permitLegacy: true });
      runVP(["run", "--filter", infra.model.api.name, "verify"]);
      const config = ["--config", "./.wrangler/production/wrangler.json"];
      for (const name of [infra.model.api.management_database.name, database.name]) {
        runWrangler({ directory: "api", args: ["d1", "time-travel", "info", name, ...config] });
        runWrangler({
          directory: "api",
          args: ["d1", "migrations", "apply", name, "--remote", "--force", ...config],
        });
      }
      await checkMigrations(cf, infra, database.uuid);
      console.log("Remote migrations verified; no deployment or routing changes.");
      return;
    }
    if (command === "smoke") {
      await smokeAPI(infra);
      await smokeClients(infra);
      return;
    }
    const receipt = JSON.parse(readFileSync(RECEIPT, "utf8"));
    validateReceipt(infra, state, receipt, sourceFingerprint(), await activeRelease(cf, infra));
    await smokeAPI(infra);
    await smokeClients(infra);
    const plan = await retirementPlan(cf, infra, state);
    for (const step of plan) runWrangler(step);
    console.log(
      "Unused old Workers retired. Management/form databases, queues and messages were retained.",
    );
  } finally {
    unlock();
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href)
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
