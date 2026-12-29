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
    for (const path of ["_worker.js", "functions", "dist/_worker.js", "dist/_routes.json"])
      if (existsSync(resolve(infra.root, client.directory, path)))
        throw new Error(`${client.directory}: remove static Worker backend artifacts`);
}

/** The prebuilt API Worker must be the production one, bound to the real database. */
export function validateAPIBuild(infra, databaseId) {
  const built = JSON.parse(
    readFileSync(
      resolve(infra.root, "api/.cloudflare/output/v1/workers/default/worker.config.json"),
      "utf8",
    ),
  );
  if (
    built.name !== infra.model.api.name ||
    built.env?.DB?.id !== databaseId ||
    Object.keys(built.env).some((name) => name.startsWith("LOCAL_"))
  )
    throw new Error("The API build is not the production Worker bound to the ama database");
}

export async function checkSecrets(cf, infra, databaseId) {
  const secrets = await cf.get(cf.accountPath(`/workers/scripts/${infra.model.api.name}/secrets`), {
    allow404: true,
  });
  const names = new Set(
    (secrets ?? []).filter((secret) => secret.type === "secret_text").map((secret) => secret.name),
  );
  const missing = infra.model.api.required_secrets.filter((name) => !names.has(name));
  if (missing.length)
    throw new Error(
      `Missing ${infra.model.api.name} Worker secrets: ${missing.join(", ")}. Stop: provide values in the environment; values are never logged or copied.`,
    );
  const settings = await cf.get(
    cf.accountPath(`/workers/scripts/${infra.model.api.name}/settings`),
  );
  const db = (settings.bindings ?? []).find(
    (binding) => binding.name === "DB" && binding.type === "d1",
  );
  if (db?.id !== databaseId)
    throw new Error(
      "The API Worker's DB binding does not match the ama database; never bind a different database.",
    );
  if ((settings.bindings ?? []).some((binding) => binding.name.startsWith("LOCAL_")))
    throw new Error("Remove development-only LOCAL_API_ORIGIN / LOCAL_ bindings from production");
}

export async function checkMigrations(cf, infra, databaseId) {
  const directory = "api/drizzle/migrations";
  const expected = readdirSync(resolve(infra.root, directory))
    .filter((name) => name.endsWith(".sql"))
    .sort();
  const result = await cf.mutate("POST", cf.accountPath(`/d1/database/${databaseId}/query`), {
    sql: "SELECT name FROM d1_migrations ORDER BY name;",
  });
  const actual = result?.[0]?.results?.map((row) => row.name).sort();
  if (result?.[0]?.success !== true || JSON.stringify(actual) !== JSON.stringify(expected))
    throw new Error(
      `${directory}: production migrations do not match; run npm run infra:migrate first`,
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
