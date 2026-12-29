import { existsSync, readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";

export function validateBuild(infra, env = process.env) {
  const origin = `https://${infra.model.api.hostname}`;
  if (env.VITE_API_ORIGIN && env.VITE_API_ORIGIN !== origin)
    throw new Error("Production Gest must target the exact API origin");
  const directory = resolve(infra.root, "gest/dist/assets");
  const scripts = readdirSync(directory)
    .filter((file) => file.endsWith(".js"))
    .map((file) => readFileSync(resolve(directory, file), "utf8"))
    .join("\n");
  if (!scripts.includes(origin) || /https?:\/\/(?:localhost|127\.0\.0\.1):8787/.test(scripts))
    throw new Error("The Gest build does not exclusively target the production API");
  const html = readFileSync(
    resolve(infra.root, "project/dist/trasformazioni-in-movimento/index.html"),
    "utf8",
  );
  const key = html.match(/data-sitekey="([^"]+)"/)?.[1];
  if (!key || /^(?:1x|2x|3x)0{10,}/.test(key))
    throw new Error(
      "Build the project with a real production PUBLIC_TURNSTILE_SITE_KEY, not a dummy key",
    );
  if (env.PUBLIC_TURNSTILE_SITE_KEY && key !== env.PUBLIC_TURNSTILE_SITE_KEY)
    throw new Error("The project build uses a different Turnstile widget");
  if (
    !html.includes(`${origin}/api/forms/trasformazioni-in-movimento`) ||
    /https?:\/\/(?:localhost|127\.0\.0\.1):8787/.test(html)
  )
    throw new Error("The project form must post to the production API");
  for (const client of infra.model.clients)
    for (const path of [
      "_worker.js",
      "functions",
      "dist/_worker.js",
      "dist/_routes.json",
      "dist/_redirects",
    ])
      if (existsSync(resolve(infra.root, client.directory, path)))
        throw new Error(
          `${client.directory}: remove backend bundles and retired static deployment artifacts`,
        );
}
export async function checkSecrets(cf, infra, { requireTurnstile = true } = {}) {
  const secrets = await cf.get(cf.accountPath(`/workers/scripts/${infra.model.api.name}/secrets`), {
    allow404: true,
  });
  const names = new Set(
    (secrets ?? []).filter((secret) => secret.type === "secret_text").map((secret) => secret.name),
  );
  const missing = infra.model.api.required_secrets.filter(
    (name) => (requireTurnstile || name !== "TURNSTILE_SECRET_KEY") && !names.has(name),
  );
  if (missing.length)
    throw new Error(
      `Missing preserved Worker secrets: ${missing.join(", ")}. Stop: never recreate BETTER_AUTH_SECRET or invent a Resend credential; IaC installs Turnstile.`,
    );
  const settings = await cf.get(
    cf.accountPath(`/workers/scripts/${infra.model.api.name}/settings`),
  );
  const db = (settings.bindings ?? []).find(
    (binding) => binding.name === "DB" && binding.type === "d1",
  );
  if (db?.id !== infra.model.api.management_database.id)
    throw new Error(
      "The existing Worker's management D1 binding does not match; never replace user credentials with another database.",
    );
  for (const name of infra.model.api.preserved_variables) {
    if (
      !names.has(name) &&
      !(settings.bindings ?? []).some(
        (binding) => binding.name === name && binding.type === "plain_text",
      )
    )
      throw new Error(
        `The existing ${name} signup binding is missing; do not change authentication policy automatically.`,
      );
  }
  if ((settings.bindings ?? []).some((binding) => binding.name === "LOCAL_API_ORIGIN"))
    throw new Error("Remove the development-only LOCAL_API_ORIGIN binding from production");
}
export async function checkMigrations(cf, infra, databaseId) {
  for (const [id, directory] of [
    [infra.model.api.management_database.id, "api/drizzle/migrations"],
    [databaseId, "api/forms/migrations"],
  ]) {
    const expected = readdirSync(resolve(infra.root, directory))
      .filter((name) => name.endsWith(".sql"))
      .sort();
    const result = await cf.mutate("POST", cf.accountPath(`/d1/database/${id}/query`), {
      sql: "SELECT name FROM d1_migrations ORDER BY name;",
    });
    const actual = result?.[0]?.results?.map((row) => row.name).sort();
    if (result?.[0]?.success !== true || JSON.stringify(actual) !== JSON.stringify(expected))
      throw new Error(
        `${directory}: production migrations do not match; run the explicit infra:migrate stage first`,
      );
  }
}
export async function activeRelease(cf, infra) {
  const deployments = {};
  for (const worker of [infra.model.api, ...infra.model.clients]) {
    const result = await cf.get(cf.accountPath(`/workers/scripts/${worker.name}/deployments`));
    if (!result?.deployments?.[0]?.id)
      throw new Error(`Cannot identify the active Worker deployment: ${worker.name}`);
    deployments[worker.name] = result.deployments[0].id;
  }
  return deployments;
}
export function validateReceipt(infra, state, receipt, source, deployments) {
  if (
    receipt.version !== 2 ||
    receipt.account !== state.account ||
    receipt.zone !== state.zone.id ||
    receipt.source !== source ||
    receipt.sitekey !==
      state.widgets.find((widget) => widget.name === infra.model.turnstile.name)?.sitekey ||
    JSON.stringify(receipt.deployments) !== JSON.stringify(deployments)
  )
    throw new Error(
      "The verified Worker release receipt is stale; deploy and smoke-test the current release before retiring old Workers",
    );
}
async function readHTTP(url, fetch, headers) {
  const response = await fetch(url, {
    headers,
    redirect: "manual",
    signal: AbortSignal.timeout(15_000),
  });
  if (response.status !== 200)
    throw new Error(`Smoke check failed: ${url} (HTTP ${response.status})`);
  return response;
}
export async function smokeAPI(infra, fetch = globalThis.fetch) {
  const origin = `https://${infra.model.api.hostname}`;
  const health = await (await readHTTP(`${origin}/api/health`, fetch)).json();
  const config = await (await readHTTP(`${origin}/api/config`, fetch)).json();
  const jwks = await (await readHTTP(`${origin}/api/auth/jwks`, fetch)).json();
  if (
    health.ok !== true ||
    config.appUrl !== origin ||
    !Array.isArray(jwks.keys) ||
    !jwks.keys.length
  )
    throw new Error(
      "API health, auth keys or issuer configuration failed the production smoke check",
    );
  const response = await readHTTP(`${origin}/.well-known/oauth-protected-resource/mcp`, fetch);
  if ((await response.json()).resource !== `${origin}/mcp`)
    throw new Error("MCP discovery advertises the wrong API origin");
  for (const [host, path, method] of [
    [infra.model.clients[0].hostname, "/api/auth/get-session", "GET"],
    [infra.model.clients[1].hostname, "/api/forms/trasformazioni-in-movimento", "POST"],
  ]) {
    const originHeader = `https://${host}`;
    const preflight = await fetch(`${origin}${path}`, {
      method: "OPTIONS",
      headers: {
        Origin: originHeader,
        "Access-Control-Request-Method": method,
        "Access-Control-Request-Headers": "content-type",
      },
      redirect: "manual",
      signal: AbortSignal.timeout(15_000),
    });
    if (
      preflight.status !== 204 ||
      preflight.headers.get("access-control-allow-origin") !== originHeader ||
      preflight.headers.get("access-control-allow-credentials") !== "true"
    )
      throw new Error(`Production CORS smoke check failed for ${host}`);
  }
}
export async function smokeClient(client, fetch = globalThis.fetch) {
  const origin = `https://${client.hostname}`;
  const routes =
    client.directory === "gest"
      ? ["/login", "/consent", "/reimposta-password"]
      : [
          "/trasformazioni-in-movimento/",
          "/trasformazioni-in-movimento/grazie/",
          "/trasformazioni-in-movimento/privacy/",
        ];
  const headers = { Accept: "text/html", "Sec-Fetch-Mode": "navigate" };
  for (const route of routes) {
    const html = await (await readHTTP(`${origin}${route}`, fetch, headers)).text();
    if (
      client.directory === "gest"
        ? !html.includes("Gest · Gestione associazione")
        : !html.includes("Trasformazioni")
    )
      throw new Error(`Unexpected static page: ${origin}${route}`);
  }
  if (client.directory === "project") {
    const response = await fetch(`${origin}/ama-deployment-unknown-route`, {
      headers,
      redirect: "manual",
      signal: AbortSignal.timeout(15_000),
    });
    if (response.status !== 404) throw new Error("The project site lost its static 404 behavior");
  }
}
export async function smokeClients(infra, fetch = globalThis.fetch) {
  for (const client of infra.model.clients) await smokeClient(client, fetch);
}
export async function waitForSmoke(
  check,
  {
    timeout = 120_000,
    sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    now = Date.now,
  } = {},
) {
  const deadline = now() + timeout;
  let failure;
  do {
    try {
      await check();
      return;
    } catch (error) {
      failure = error;
    }
    await sleep(2000);
  } while (now() < deadline);
  throw new Error(
    `${failure.message}. Deployment/DNS/TLS may still be propagating; inspect before retrying. No automatic rollback.`,
  );
}
