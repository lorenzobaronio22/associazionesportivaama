// No credential files, API tokens, response bodies or secret values are logged.
export class Cloudflare {
  static async connect(infra, { env = process.env, fetch = globalThis.fetch } = {}) {
    const token = env.CLOUDFLARE_API_TOKEN;
    if (!token)
      throw new Error(
        "Set CLOUDFLARE_API_TOKEN (required permissions are listed in infra/README.md).",
      );
    let account = env.CLOUDFLARE_ACCOUNT_ID;
    if (!account) {
      // The zone lookup needs no account ID; it is what identifies the account.
      const lookup = Object.assign(Object.create(Cloudflare.prototype), { token, fetch });
      const accounts = new Set(
        (await lookup.list("/zones", { name: infra.model.zone }))
          .filter((zone) => zone.name === infra.model.zone && zone.status === "active")
          .map((zone) => zone.account.id),
      );
      if (accounts.size !== 1)
        throw new Error(
          "Cannot uniquely identify the account containing the active zone; no resources were changed.",
        );
      [account] = accounts;
    }
    return new Cloudflare({
      env: { CLOUDFLARE_ACCOUNT_ID: account, CLOUDFLARE_API_TOKEN: token },
      fetch,
    });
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
