// No credential files, OAuth tokens, response bodies or secret values are logged.
import { wranglerJSON } from "./auth.mjs";

export class Cloudflare {
  static async connect(
    infra,
    { env = process.env, cli = wranglerJSON, fetch = globalThis.fetch } = {},
  ) {
    let token = env.CLOUDFLARE_API_TOKEN;
    if (!token) {
      const auth = await cli(["auth", "token"], env);
      if (
        !["oauth", "api_token"].includes(auth?.type) ||
        typeof auth.token !== "string" ||
        !auth.token
      )
        throw new Error("Use Wrangler login or an API token; Global API keys are not supported.");
      token = auth.token;
    }
    if (env.CLOUDFLARE_ACCOUNT_ID)
      return new Cloudflare({
        env: { CLOUDFLARE_ACCOUNT_ID: env.CLOUDFLARE_ACCOUNT_ID, CLOUDFLARE_API_TOKEN: token },
        fetch,
      });
    const user = await cli(["whoami"], env);
    if (user.loggedIn !== true || !Array.isArray(user.accounts) || !user.accounts.length)
      throw new Error("Wrangler has no accessible account; run npm run cloudflare:login.");
    const matches = [];
    for (const entry of user.accounts) {
      const candidate = new Cloudflare({
        env: { CLOUDFLARE_ACCOUNT_ID: entry.id, CLOUDFLARE_API_TOKEN: token },
        fetch,
      });
      const databases = await candidate.list(candidate.accountPath("/d1/database"));
      if (
        databases.some(
          (db) =>
            db.name === infra.model.api.management_database.name &&
            db.uuid === infra.model.api.management_database.id,
        )
      )
        matches.push(candidate);
    }
    if (matches.length !== 1)
      throw new Error(
        "Cannot uniquely identify the account containing the preserved management D1; no resources were changed.",
      );
    return matches[0];
  }
  deploymentEnv(env = process.env) {
    // Pin the exact credential/account for every child CLI, including profiles.
    // This is process memory, never a shell assignment, argument or state file.
    return { ...env, CLOUDFLARE_ACCOUNT_ID: this.account, CLOUDFLARE_API_TOKEN: this.token };
  }
  constructor({ env = process.env, fetch = globalThis.fetch } = {}) {
    if (!/^[a-f\d]{32}$/i.test(env.CLOUDFLARE_ACCOUNT_ID ?? ""))
      throw new Error("Set the exact CLOUDFLARE_ACCOUNT_ID for this deployment");
    if (!env.CLOUDFLARE_API_TOKEN)
      throw new Error("Set CLOUDFLARE_API_TOKEN; do not put it in source or a deployment snapshot");
    this.account = env.CLOUDFLARE_ACCOUNT_ID;
    this.token = env.CLOUDFLARE_API_TOKEN;
    this.fetch = fetch;
  }
  accountPath(path) {
    return `/accounts/${this.account}${path}`;
  }
  async request(method, path, body, { allow404 = false } = {}) {
    if (!path.startsWith("/") || path.startsWith("//") || path.includes(".."))
      throw new Error("Invalid Cloudflare API path");
    let response;
    try {
      response = await this.fetch(`https://api.cloudflare.com/client/v4${path}`, {
        method,
        headers: { Authorization: `Bearer ${this.token}`, "Content-Type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
        redirect: "error",
        signal: AbortSignal.timeout(30_000),
      });
    } catch {
      throw new Error(
        `Cloudflare ${method} ${path} did not complete. Inspect the remote state before retrying; no automatic mutation retry.`,
      );
    }
    if (response.status === 404 && allow404) return null;
    let data;
    try {
      data = await response.json();
    } catch {
      throw new Error(
        `Cloudflare ${method} ${path}: invalid JSON response (HTTP ${response.status})`,
      );
    }
    if (!response.ok || data.success !== true) {
      const codes = (data.errors ?? [])
        .map((error) => error.code)
        .filter((code) => Number.isInteger(code))
        .join(",");
      throw new Error(
        `Cloudflare ${method} ${path} failed (HTTP ${response.status}${codes ? `; codes ${codes}` : ""}). Inspect before retrying.`,
      );
    }
    return data;
  }
  async get(path, options) {
    return (await this.request("GET", path, undefined, options))?.result ?? null;
  }
  async mutate(method, path, body) {
    return (await this.request(method, path, body)).result;
  }
  async list(path, query = {}) {
    const result = [];
    for (let page = 1; page <= 1000; page += 1) {
      const params = new URLSearchParams({ ...query, per_page: "100", page: String(page) });
      const data = await this.request("GET", `${path}?${params}`);
      if (!Array.isArray(data.result))
        throw new Error(`Unexpected Cloudflare list response: ${path}`);
      result.push(...data.result);
      const info = data.result_info;
      const pageSize = info?.per_page ?? 100;
      const pages =
        info?.total_pages ??
        (info?.total_count !== undefined ? Math.ceil(info.total_count / pageSize) : undefined);
      if (pages !== undefined ? page >= pages : data.result.length < pageSize) return result;
      if (!data.result.length)
        throw new Error(`Cloudflare pagination returned an unexpected empty page: ${path}`);
    }
    throw new Error(`Cloudflare pagination exceeded its safety limit: ${path}`);
  }
}
