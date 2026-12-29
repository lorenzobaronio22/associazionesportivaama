import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parse, printParseErrorCode } from "jsonc-parser";

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
export const STATE = resolve(ROOT, ".verification/deployment");
export const PRODUCTION_CONFIG = resolve(ROOT, "api/.wrangler/production/wrangler.json");
export function readConfig(path) {
  const errors = [];
  const result = parse(readFileSync(path, "utf8"), errors, { allowTrailingComma: true });
  if (errors.length)
    throw new Error(`${path}: invalid JSONC (${printParseErrorCode(errors[0].error)})`);
  return result;
}
const customDomain = (hostname) => [{ pattern: hostname, custom_domain: true }];
export function loadInfrastructure(root = ROOT) {
  const model = readConfig(resolve(root, "infra/cloudflare.json"));
  const api = readConfig(resolve(root, "api/wrangler.jsonc"));
  if (
    Object.keys(model).some(
      (key) => !["version", "zone", "api", "clients", "turnstile"].includes(key),
    )
  )
    throw new Error("Retired or unrecognized infrastructure configuration");
  if (model.version !== 1 || model.zone !== "associazionesportivaama.org")
    throw new Error("Unrecognized production infrastructure contract");
  if (
    model.api.name !== "iam-app" ||
    model.api.package !== "ama-api" ||
    model.api.hostname !== `api.${model.zone}` ||
    model.api.directory !== "api"
  )
    throw new Error("Expected the shared API Worker only");
  if (
    api.name !== model.api.name ||
    api.main !== "./src/index.ts" ||
    api.assets ||
    api.workers_dev !== false ||
    JSON.stringify(api.routes) !== JSON.stringify(customDomain(model.api.hostname))
  )
    throw new Error("The API Worker must have one API custom domain and no static assets");
  const iam = api.d1_databases?.find((db) => db.binding === "DB");
  const requests = api.d1_databases?.find((db) => db.binding === "REQUESTS_DB");
  if (
    model.api.management_database.name !== "iam-app" ||
    model.api.management_database.id !== "a3ee1931-5d86-43ca-a129-2689e6e94303" ||
    iam?.database_name !== model.api.management_database.name ||
    iam.database_id !== model.api.management_database.id ||
    iam.migrations_dir !== "drizzle/migrations"
  )
    throw new Error("Never rename, replace or recreate the management D1 database");
  if (
    requests?.database_name !== "projects-form-requests" ||
    requests.database_name !== model.api.requests_database ||
    requests.migrations_dir !== "forms/migrations" ||
    api.d1_databases.length !== 2
  )
    throw new Error("Expected separate form-request D1 storage");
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
    if (existsSync(resolve(root, directory, "public/_redirects")))
      throw new Error(
        `${directory}: remove legacy API redirects; clients use the API origin directly`,
      );
  }
  for (const directory of ["api", "gest", "project"])
    if (existsSync(resolve(root, directory, ".wrangler/deploy/config.json")))
      throw new Error(
        `${directory}: inspect/remove the stale generated deployment marker, not the local database state`,
      );
  if (
    JSON.stringify(model.api.queues) !==
      JSON.stringify(["projects-form-email-dead", "projects-form-email"]) ||
    JSON.stringify(api.queues.producers.map((q) => q.queue)) !==
      JSON.stringify(["projects-form-email"]) ||
    api.queues.consumers.length !== 2 ||
    api.queues.consumers.some((q) => !model.api.queues.includes(q.queue))
  )
    throw new Error("Unexpected queue identity");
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
    JSON.stringify(["BETTER_AUTH_SECRET", "RESEND_API_KEY", "TURNSTILE_SECRET_KEY"])
  )
    throw new Error("Required production secret names must not be weakened");
  if (JSON.stringify(model.api.preserved_variables) !== JSON.stringify(["ALLOWED_EMAILS"]))
    throw new Error("Preserve the existing management signup policy");
  if (Object.hasOwn(api.vars ?? {}, "LOCAL_API_ORIGIN"))
    throw new Error("LOCAL_API_ORIGIN must never be deployed");
  return { model, api, root };
}
export function resolvedConfig(infra, databaseId, configPath = PRODUCTION_CONFIG) {
  if (
    !/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(databaseId) ||
    databaseId === infra.model.api.management_database.id
  )
    throw new Error("A distinct real form D1 ID is required");
  const source = infra.api.d1_databases.find((db) => db.binding === "REQUESTS_DB").database_id;
  if (source !== "REPLACE_WITH_D1_DATABASE_ID" && source !== databaseId)
    throw new Error("The configured form D1 ID disagrees with the existing named resource");
  const config = structuredClone(infra.api);
  delete config.$schema;
  config.main = resolve(infra.root, "api", config.main);
  // Wrangler joins tsconfig to its config directory (even for absolute paths).
  config.tsconfig = relative(dirname(configPath), resolve(infra.root, "api/tsconfig.worker.json"));
  config.d1_databases = config.d1_databases.map((db) => ({
    ...db,
    database_id: db.binding === "REQUESTS_DB" ? databaseId : db.database_id,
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
function hashDirectories(root, directories, hash, validate) {
  const visit = (path) => {
    for (const entry of readdirSync(resolve(root, path), { withFileTypes: true }).sort((a, b) =>
      a.name.localeCompare(b.name),
    )) {
      const name = `${path}/${entry.name}`;
      if (entry.isSymbolicLink()) throw new Error(`Unexpected symlink: ${name}`);
      validate?.(name, entry);
      if (entry.isDirectory()) visit(name);
      else {
        hash.update(name);
        hash.update(readFileSync(resolve(root, name)));
      }
    }
  };
  for (const directory of directories) if (existsSync(resolve(root, directory))) visit(directory);
}
export function sourceFingerprint(root = ROOT) {
  const hash = createHash("sha256");
  hashDirectories(
    root,
    [
      "scripts",
      "infra",
      "api/scripts",
      "api/src",
      "api/worker",
      "api/forms/src",
      "api/forms/migrations",
      "api/drizzle",
      "gest/src",
      "gest/public",
      "project/src",
      "project/public",
    ],
    hash,
  );
  for (const path of [
    "package.json",
    "package-lock.json",
    "vite.config.ts",
    "api/package.json",
    "api/wrangler.jsonc",
    "api/worker-configuration.d.ts",
    "api/vitest.config.ts",
    "api/drizzle.config.ts",
    "api/forms/migrations.checksums.json",
    "api/tsconfig.worker.json",
    "api/tsconfig.test.json",
    "gest/package.json",
    "gest/wrangler.jsonc",
    "gest/vite.config.ts",
    "gest/index.html",
    "gest/tsconfig.app.json",
    "project/package.json",
    "project/wrangler.jsonc",
    "project/astro.config.mjs",
    "project/tsconfig.json",
  ]) {
    hash.update(path);
    hash.update(readFileSync(resolve(root, path)));
  }
  return hash.digest("hex");
}
export function artifactFingerprint(root = ROOT) {
  const hash = createHash("sha256");
  for (const path of ["gest/dist", "project/dist"])
    if (!existsSync(resolve(root, path))) throw new Error(`Missing static build: ${path}`);
  hashDirectories(root, ["gest/dist", "project/dist"], hash, (name, entry) => {
    if (/^(?:\.env|\.dev\.vars|_worker\.js|_routes\.json|_redirects)/.test(entry.name))
      throw new Error(`Unsafe or retired static build output: ${name}`);
  });
  return hash.digest("hex");
}
