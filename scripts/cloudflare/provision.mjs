// Explicit IaC stages for the single-database architecture.
import { inventory, provisionPlan, validateInventory } from "./inventory.mjs";
import { checkMigrations, checkSecrets } from "./release.mjs";
import { writeProductionConfig } from "./config.mjs";

export async function provision(cf, infra, runWrangler, writeConfig = writeProductionConfig) {
  let state = validateInventory(infra, await inventory(cf, infra), { permitLegacy: true });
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
  state = validateInventory(infra, await inventory(cf, infra), { permitLegacy: true });
  if (provisionPlan(infra, state).length)
    throw new Error(
      "Provisioning is incomplete; inspect partial resource creation before retrying.",
    );
  const database = state.databases.find((db) => db.name === infra.model.api.database.name);
  const widget = state.widgets.find((entry) => entry.name === infra.model.turnstile.name);
  writeConfig(infra, database.uuid);
  return { state, database, widget };
}

async function currentSecretNames(cf, infra) {
  const secrets = await cf.get(
    cf.accountPath(`/workers/scripts/${infra.model.api.name}/secrets`),
    { allow404: true },
  );
  return new Set(
    (secrets ?? [])
      .filter((secret) => secret.type === "secret_text")
      .map((secret) => secret.name),
  );
}

/** Env inputs a first deploy needs before a new Worker can be created. */
export async function missingSecretInputs(cf, infra, env = process.env) {
  const names = await currentSecretNames(cf, infra);
  return infra.model.api.required_secrets.filter(
    (name) => !names.has(name) && name !== "TURNSTILE_SECRET_KEY" && !env[name],
  );
}

export async function installSecrets(cf, infra, widget, env = process.env) {
  const names = await currentSecretNames(cf, infra);
  const missing = infra.model.api.required_secrets.filter((name) => !names.has(name));
  if (!missing.length) return;
  let widgetSecret;
  if (missing.includes("TURNSTILE_SECRET_KEY")) {
    const details = await cf.get(
      cf.accountPath(`/challenges/widgets/${encodeURIComponent(widget.sitekey)}`),
    );
    if (
      details?.sitekey !== widget.sitekey ||
      details.name !== infra.model.turnstile.name ||
      details.mode !== infra.model.turnstile.mode ||
      JSON.stringify([...details.domains].sort()) !==
        JSON.stringify(infra.model.turnstile.domains) ||
      typeof details.secret !== "string" ||
      !details.secret
    )
      throw new Error(
        "Cannot safely obtain the managed widget's matching secret; no secret was logged.",
      );
    widgetSecret = details.secret;
  }
  for (const name of missing) {
    const value = name === "TURNSTILE_SECRET_KEY" ? widgetSecret : env[name];
    if (typeof value !== "string" || !value)
      throw new Error(
        `Missing secret input ${name} for the new ${infra.model.api.name} Worker; set it in the environment. Values are never logged or stored.`,
      );
    await cf.mutate("PUT", cf.accountPath(`/workers/scripts/${infra.model.api.name}/secrets`), {
      name,
      type: "secret_text",
      text: value,
    });
  }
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
  const name = infra.model.api.database.name;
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
  await checkMigrations(cf, infra, database.uuid);
}
