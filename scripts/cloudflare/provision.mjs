// Explicit IaC stages, shared by infra:apply and the confirmed first migration.
// Never create the backend Worker/management D1 or alter authentication material.
import { inventory, provisionPlan, validateInventory } from "./inventory.mjs";
import { legacyLayout } from "./migration.mjs";
import { checkMigrations, checkSecrets } from "./release.mjs";
import { writeProductionConfig } from "./config.mjs";

export async function provision(cf, infra, runWrangler, writeConfig = writeProductionConfig) {
  let state = validateInventory(infra, await inventory(cf, infra), legacyLayout(infra));
  await checkSecrets(cf, infra, { requireTurnstile: false });
  for (const step of provisionPlan(infra, state)) {
    if (step.widget) {
      // The returned secret is not logged, serialized or stored on disk.
      await cf.mutate("POST", cf.accountPath("/challenges/widgets"), {
        ...step.widget,
        region: "world",
        clearance_level: "no_clearance",
      });
    } else runWrangler(step, cf.deploymentEnv());
  }
  state = validateInventory(infra, await inventory(cf, infra), legacyLayout(infra));
  if (provisionPlan(infra, state).length)
    throw new Error(
      "Provisioning is incomplete; inspect partial resource creation before retrying.",
    );
  const widget = state.widgets.find((entry) => entry.name === infra.model.turnstile.name);
  const details = await cf.get(
    cf.accountPath(`/challenges/widgets/${encodeURIComponent(widget.sitekey)}`),
  );
  if (
    details?.sitekey !== widget.sitekey ||
    details.name !== infra.model.turnstile.name ||
    details.mode !== infra.model.turnstile.mode ||
    JSON.stringify([...details.domains].sort()) !== JSON.stringify(infra.model.turnstile.domains) ||
    typeof details.secret !== "string" ||
    !details.secret
  )
    throw new Error(
      "Cannot safely obtain the managed widget's matching secret; no secret was logged.",
    );
  await cf.mutate("PUT", cf.accountPath(`/workers/scripts/${infra.model.api.name}/secrets`), {
    name: "TURNSTILE_SECRET_KEY",
    type: "secret_text",
    text: details.secret,
  });
  await checkSecrets(cf, infra);
  const database = state.databases.find((db) => db.name === infra.model.api.requests_database);
  writeConfig(infra, database.uuid);
  return { state, database, widget };
}
export async function migrateDatabases(
  cf,
  infra,
  database,
  runWrangler,
  writeConfig = writeProductionConfig,
) {
  writeConfig(infra, database.uuid);
  const config = ["--config", "./.wrangler/production/wrangler.json"];
  for (const name of [infra.model.api.management_database.name, database.name]) {
    runWrangler(
      { directory: "api", args: ["d1", "time-travel", "info", name, ...config] },
      cf.deploymentEnv(),
    );
    runWrangler(
      {
        directory: "api",
        args: ["d1", "migrations", "apply", name, "--remote", "--force", ...config],
      },
      cf.deploymentEnv(),
    );
  }
  await checkMigrations(cf, infra, database.uuid);
}
