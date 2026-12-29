import { inventory, provisionPlan, validateInventory } from "./inventory.mjs";
import { checkMigrations } from "./release.mjs";
import { runCF } from "./cli.mjs";

export async function provision(cf, infra) {
  let state = validateInventory(infra, await inventory(cf, infra));
  for (const step of provisionPlan(infra, state)) {
    if (step.widget) {
      // The returned secret is not logged, serialized or stored on disk.
      await cf.mutate("POST", cf.accountPath("/challenges/widgets"), {
        ...step.widget,
        region: "world",
        clearance_level: "no_clearance",
      });
    } else if (step.database) {
      await cf.mutate("POST", cf.accountPath("/d1/database"), { name: step.database });
    } else {
      await cf.mutate("POST", cf.accountPath("/queues"), { queue_name: step.queue });
    }
  }
  state = validateInventory(infra, await inventory(cf, infra));
  if (provisionPlan(infra, state).length)
    throw new Error(
      "Provisioning is incomplete; inspect partial resource creation before retrying.",
    );
  const database = state.databases.find((db) => db.name === infra.model.api.database.name);
  const widget = state.widgets.find((entry) => entry.name === infra.model.turnstile.name);
  return { state, database, widget };
}

async function currentSecretNames(cf, infra) {
  const secrets = await cf.get(cf.accountPath(`/workers/scripts/${infra.model.api.name}/secrets`), {
    allow404: true,
  });
  return new Set(
    (secrets ?? []).filter((secret) => secret.type === "secret_text").map((secret) => secret.name),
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

/** The Time Travel restore point for the database as it is now. */
export async function bookmarkDatabase(cf, database) {
  const { bookmark } = await cf.get(
    cf.accountPath(`/d1/database/${database.uuid}/time_travel/bookmark`),
  );
  if (!bookmark) throw new Error("Cloudflare returned no D1 bookmark; nothing was changed.");
  console.log(`D1 bookmark before changes: ${bookmark}`);
}

export async function migrateDatabases(cf, infra, database, run = runCF) {
  await bookmarkDatabase(cf, database);
  run(
    "api",
    ["d1", "migrations", "apply", database.uuid, "--dir", "drizzle/migrations"],
    cf.deploymentEnv(),
  );
  await checkMigrations(cf, infra, database.uuid);
}
