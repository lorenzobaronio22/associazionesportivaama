import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parse, printParseErrorCode } from "jsonc-parser";

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
export const PRODUCTION_CONFIG = resolve(ROOT, "api/.wrangler/production/wrangler.json");
const DATABASE_ID_PLACEHOLDER = "REPLACE_WITH_AMA_DATABASE_ID";

export function readConfig(path) {
  const errors = [];
  const result = parse(readFileSync(path, "utf8"), errors, { allowTrailingComma: true });
  if (errors.length)
    throw new Error(`${path}: invalid JSONC (${printParseErrorCode(errors[0].error)})`);
  return result;
}
const customDomain = (hostname) => [{ pattern: hostname, custom_domain: true }];
const uuidPattern = /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i;

export function loadInfrastructure(root = ROOT) {
  const model = readConfig(resolve(root, "infra/cloudflare.json"));
  const api = readConfig(resolve(root, "api/wrangler.jsonc"));
  if (
    Object.keys(model).some(
      (key) => !["version", "zone", "api", "clients", "turnstile"].includes(key),
    )
  )
    throw new Error("Unrecognized infrastructure configuration");
  if (model.version !== 3 || model.zone !== "associazionesportivaama.org")
    throw new Error("Unrecognized production infrastructure contract");
  if (
    model.api.name !== "ama-api" ||
    model.api.hostname !== `api.${model.zone}` ||
    model.api.database?.name !== "ama"
  )
    throw new Error("Expected the single ama-api Worker and the single ama database");
  if (
    api.name !== model.api.name ||
    api.main !== "./src/index.ts" ||
    api.assets ||
    api.workers_dev !== false ||
    JSON.stringify(api.routes) !== JSON.stringify(customDomain(model.api.hostname))
  )
    throw new Error("The API Worker must have one API custom domain and no static assets");
  if (
    !Array.isArray(api.d1_databases) ||
    api.d1_databases.length !== 1 ||
    api.d1_databases[0].binding !== "DB" ||
    api.d1_databases[0].database_name !== model.api.database.name ||
    api.d1_databases[0].migrations_dir !== "drizzle/migrations" ||
    api.d1_databases[0].database_id !== DATABASE_ID_PLACEHOLDER
  )
    throw new Error("Expected one DB binding for the ama database with bookmarked migrations");
  const expectedQueues = ["ama-form-email-dead", "ama-form-email"];
  if (
    JSON.stringify(model.api.queues) !== JSON.stringify(expectedQueues) ||
    JSON.stringify(api.queues?.producers?.map((q) => q.queue)) !==
      JSON.stringify(["ama-form-email"]) ||
    api.queues?.consumers?.length !== 2 ||
    api.queues.consumers.some((q) => !expectedQueues.includes(q.queue)) ||
    api.queues.consumers.find((q) => q.queue === "ama-form-email")?.dead_letter_queue !==
      "ama-form-email-dead"
  )
    throw new Error("Unexpected form email queue identity");
  const expected = [
    ["gest", "ama-gest", "single-page-application"],
    ["project", "ama-projects", "404-page"],
  ];
  if (model.clients?.length !== expected.length)
    throw new Error("Expected exactly two static asset Workers");
  for (const [index, [directory, name, notFound]] of expected.entries()) {
    const client = model.clients[index];
    const hostname = `${directory === "project" ? "projects" : "gest"}.${model.zone}`;
    const config = readConfig(resolve(root, directory, "wrangler.jsonc"));
    if (
      client.directory !== directory ||
      client.name !== name ||
      client.hostname !== hostname ||
      config.name !== name ||
      config.compatibility_date !== api.compatibility_date ||
      config.workers_dev !== false ||
      JSON.stringify(config.routes) !== JSON.stringify(customDomain(hostname)) ||
      JSON.stringify(config.assets) !==
        JSON.stringify({ directory: "./dist", not_found_handling: notFound })
    )
      throw new Error(`${directory}: inconsistent static Worker, custom domain or fallback`);
    if (
      Object.keys(config).some(
        (key) =>
          !["$schema", "name", "compatibility_date", "workers_dev", "routes", "assets"].includes(
            key,
          ),
      )
    )
      throw new Error(
        `${directory}: static Workers must not contain application code, bindings, vars or secrets`,
      );
  }
  if (
    JSON.stringify(model.turnstile) !==
    JSON.stringify({
      name: "ama-projects-registration",
      mode: "managed",
      domains: [`projects.${model.zone}`],
    })
  )
    throw new Error(
      "Expected a separate production Turnstile widget for the project hostname only",
    );
  if (
    JSON.stringify(model.api.required_secrets) !==
    JSON.stringify([
      "BETTER_AUTH_SECRET",
      "RESEND_API_KEY",
      "TURNSTILE_SECRET_KEY",
      "ALLOWED_EMAILS",
    ])
  )
    throw new Error("Required production secret names must not be weakened");
  if (Object.keys(api.vars ?? {}).some(name => name.startsWith("LOCAL_")))
    throw new Error("LOCAL_API_ORIGIN and other LOCAL_ bindings must never be deployed");
  return { model, api, root };
}

export function resolvedConfig(infra, databaseId, configPath = PRODUCTION_CONFIG) {
  if (!uuidPattern.test(databaseId)) throw new Error("A real ama D1 database ID is required");
  const config = structuredClone(infra.api);
  delete config.$schema;
  config.main = resolve(infra.root, "api", config.main);
  // Wrangler joins tsconfig to its config directory (even for absolute paths).
  config.tsconfig = relative(dirname(configPath), resolve(infra.root, "api/tsconfig.worker.json"));
  config.d1_databases = config.d1_databases.map((db) => ({
    ...db,
    database_id: databaseId,
    migrations_dir: resolve(infra.root, "api", db.migrations_dir),
  }));
  return config;
}

export function writeProductionConfig(infra, databaseId) {
  const config = resolvedConfig(infra, databaseId);
  mkdirSync(dirname(PRODUCTION_CONFIG), { recursive: true });
  writeFileSync(PRODUCTION_CONFIG, `${JSON.stringify(config, null, 2)}\n`);
  return PRODUCTION_CONFIG;
}
