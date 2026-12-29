#!/usr/bin/env node
// Verified release for one API Worker, two static Workers and the ama D1 database.
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { connectCloudflare } from "./cloudflare/token.mjs";
import { loadInfrastructure } from "./cloudflare/config.mjs";
import { runCF } from "./cloudflare/cli.mjs";
import { inventory, validateInventory } from "./cloudflare/inventory.mjs";
import {
  checkSecrets,
  smokeAPI,
  smokeClients,
  validateAPIBuild,
  validateBuild,
  waitForSmoke,
} from "./cloudflare/release.mjs";
import { installSecrets, missingSecretInputs } from "./cloudflare/provision.mjs";
import { dashboardVars, prepare, runVP } from "./cloudflare.mjs";

function printPlan(infra) {
  const { model } = infra;
  console.log(`Zone: ${model.zone}; account discovered with CLOUDFLARE_API_TOKEN.`);
  console.log(
    `Provision if absent: D1 database ${model.api.database.name}; queues ${model.api.queues.join(", ")}; managed Turnstile ${model.turnstile.name}.`,
  );
  console.log(
    `One API Worker ${model.api.name}: cf deploy --prebuilt (dashboard vars and secrets kept) -> ${model.api.hostname}`,
  );
  for (const client of model.clients)
    console.log(
      `${client.directory === "gest" ? "Gest" : "Project"} assets: (cd ${client.directory} && cf deploy ./dist) -> ${client.name} / ${client.hostname}`,
    );
  console.log(
    `One D1 database ${model.api.database.name}; form_requests is a table in it. All three Workers use Cloudflare-managed Custom Domains; no CNAMEs or Pages.`,
  );
}

export async function main(flags = process.argv.slice(2)) {
  if (flags.some((flag) => flag !== "--plan"))
    throw new Error("Use deploy or deploy:plan; the strict verification gate cannot be skipped");
  const infra = loadInfrastructure();
  if (flags.includes("--plan")) {
    printPlan(infra);
    return;
  }
  runVP(["run", "verify"]);
  const cf = await connectCloudflare(infra);
  const { database, widget } = await prepare(cf, infra);
  const origin = `https://${infra.model.api.hostname}`;
  if (
    (process.env.VITE_API_ORIGIN && process.env.VITE_API_ORIGIN !== origin) ||
    (process.env.PUBLIC_TURNSTILE_SITE_KEY &&
      process.env.PUBLIC_TURNSTILE_SITE_KEY !== widget.sitekey)
  )
    throw new Error(
      "Explicit production build inputs disagree with the declared API/Turnstile widget",
    );
  const buildEnv = cf.deploymentEnv({
    ...process.env,
    VITE_API_ORIGIN: origin,
    PUBLIC_TURNSTILE_SITE_KEY: widget.sitekey,
    AMA_D1_DATABASE_ID: database.uuid,
    AMA_DASHBOARD_VARS: JSON.stringify(await dashboardVars(cf, infra)),
  });
  runVP(["run", "build"], buildEnv);
  validateBuild(infra, buildEnv);
  validateAPIBuild(infra, database.uuid);
  const missingInputs = await missingSecretInputs(cf, infra, buildEnv);
  if (missingInputs.length)
    throw new Error(
      `Missing secret inputs for ${infra.model.api.name}: ${missingInputs.join(", ")}. Set them in the environment; values are never logged or stored.`,
    );
  runCF("api", ["deploy", "--prebuilt", "--no-provision"], buildEnv);
  await installSecrets(cf, infra, widget, buildEnv);
  await checkSecrets(cf, infra, database.uuid);
  await waitForSmoke(() => smokeAPI(infra));
  for (const client of infra.model.clients)
    runCF(client.directory, ["deploy", "./dist"], buildEnv);
  await waitForSmoke(() => smokeClients(infra));
  validateInventory(infra, await inventory(cf, infra));
  console.log(
    `Deployed ${infra.model.api.name}, ${infra.model.clients.map((client) => client.name).join(" and ")} on the single ${infra.model.api.database.name} database.`,
  );
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href)
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
