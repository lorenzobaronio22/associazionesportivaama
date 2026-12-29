import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const require = createRequire(import.meta.url);

/** The production `worker` section of a workspace's cloudflare.config.ts. */
export function loadWorkerConfig(root, directory) {
  const config = require(resolve(root, directory, "cloudflare.config.ts")).default;
  return (typeof config === "function" ? config({ mode: "production", isPreview: false }) : config)
    .worker;
}

const same = (actual, expected) => JSON.stringify(actual) === JSON.stringify(expected);

export function loadInfrastructure(root = ROOT, load = loadWorkerConfig) {
  const model = JSON.parse(readFileSync(resolve(root, "infra/cloudflare.json"), "utf8"));
  const api = load(root, "api");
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
    api.entrypoint !== "./src/index.ts" ||
    api.assets ||
    api.workersDev !== false ||
    !same(api.domains, [model.api.hostname])
  )
    throw new Error("The API Worker must have one API custom domain and no static assets");
  const bindings = Object.entries(api.env ?? {});
  const databases = bindings.filter(([, binding]) => binding.type === "d1");
  if (databases.length !== 1 || databases[0][0] !== "DB" || databases[0][1].name !== "ama")
    throw new Error("Expected one DB binding for the ama database");
  const expectedQueues = ["ama-form-email-dead", "ama-form-email"];
  const producers = bindings.filter(([, binding]) => binding.type === "queue");
  const consumers = (api.triggers ?? []).filter((trigger) => trigger.type === "queue");
  if (
    !same(model.api.queues, expectedQueues) ||
    !same(
      producers.map(([, binding]) => binding.name),
      ["ama-form-email"],
    ) ||
    consumers.length !== 2 ||
    consumers.some((consumer) => !expectedQueues.includes(consumer.name)) ||
    consumers.find((consumer) => consumer.name === "ama-form-email")?.deadLetterQueue !==
      "ama-form-email-dead"
  )
    throw new Error("Unexpected form email queue identity");
  const expected = [
    ["gest", "ama-gest", "single-page-application"],
    ["project", "ama-projects", "404-page"],
  ];
  if (model.clients?.length !== expected.length)
    throw new Error("Expected exactly two static asset Workers");
  for (const [index, [directory, name, notFoundHandling]] of expected.entries()) {
    const client = model.clients[index];
    const hostname = `${directory === "project" ? "projects" : "gest"}.${model.zone}`;
    const config = load(root, directory);
    if (
      client.directory !== directory ||
      client.name !== name ||
      client.hostname !== hostname ||
      config.name !== name ||
      config.compatibilityDate !== api.compatibilityDate ||
      config.workersDev !== false ||
      !same(config.domains, [hostname]) ||
      !same(config.assets, { notFoundHandling })
    )
      throw new Error(`${directory}: inconsistent static Worker, custom domain or fallback`);
    if (
      Object.keys(config).some(
        (key) => !["name", "compatibilityDate", "workersDev", "domains", "assets"].includes(key),
      )
    )
      throw new Error(
        `${directory}: static Workers must not contain application code, bindings, vars or secrets`,
      );
  }
  if (
    !same(model.turnstile, {
      name: "ama-projects-registration",
      mode: "managed",
      domains: [`projects.${model.zone}`],
    })
  )
    throw new Error(
      "Expected a separate production Turnstile widget for the project hostname only",
    );
  if (
    !same(model.api.required_secrets, [
      "BETTER_AUTH_SECRET",
      "RESEND_API_KEY",
      "TURNSTILE_SECRET_KEY",
      "ALLOWED_EMAILS",
    ])
  )
    throw new Error("Required production secret names must not be weakened");
  if (bindings.some(([name]) => name.startsWith("LOCAL_")))
    throw new Error("LOCAL_API_ORIGIN and other LOCAL_ bindings must never be deployed");
  return { model, api, root };
}
