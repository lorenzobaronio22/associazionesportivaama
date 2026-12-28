import { describe, expect, it } from "vite-plus/test";
import api from "./index";

type ApiEnv = Parameters<typeof api.fetch>[1];
const ctx = {} as ExecutionContext;
const apiUrl = "https://api.associazionesportivaama.org";
const gest = "https://gest.associazionesportivaama.org";
const projects = "https://projects.associazionesportivaama.org";

function env(): ApiEnv {
  const statement = {
    bind: () => statement,
    first: async () => null,
    all: async () => ({ success: true, results: [], meta: {} }),
    run: async () => ({ success: true, results: [], meta: {} }),
    raw: async () => [],
  };
  return {
    DB: { prepare: () => statement },
    REQUESTS_DB: { prepare: () => statement },
    FORM_RATE_LIMITER: { limit: async () => ({ success: true }) },
    EMAIL_QUEUE: { send: async () => {} },
    BETTER_AUTH_SECRET: "test-secret",
    ALLOWED_EMAILS: "",
  } as unknown as ApiEnv;
}

describe("the shared API Worker", () => {
  it("answers credentialed preflight only for known client routes", async () => {
    const response = await api.fetch(new Request(`${apiUrl}/api/members`, {
      method: "OPTIONS",
      headers: { origin: gest, "Access-Control-Request-Method": "GET" },
    }), env(), ctx);
    expect(response.status).toBe(204);
    expect(response.headers.get("Access-Control-Allow-Origin")).toBe(gest);
    expect(response.headers.get("Access-Control-Allow-Credentials")).toBe("true");
    expect(response.headers.get("Vary")).toContain("Origin");
  });
  it("does not expose Gest endpoints to the public project site", async () => {
    for (const origin of [projects, "https://attacker.example"]) {
      const response = await api.fetch(new Request(`${apiUrl}/api/members`, {
        method: "OPTIONS", headers: { origin },
      }), env(), ctx);
      expect(response.status).toBe(403);
      expect(response.headers.get("Access-Control-Allow-Origin")).toBeNull();
    }
  });
  it("allows localhost clients only when the API itself is local", async () => {
    const headers = { origin: "http://127.0.0.1:5173", "Access-Control-Request-Method": "GET" };
    const denied = await api.fetch(new Request(`${apiUrl}/api/members`, { method: "OPTIONS", headers }), env(), ctx);
    expect(denied.status).toBe(403);
    const local = await api.fetch(new Request("http://127.0.0.1:8787/api/members", { method: "OPTIONS", headers }), env(), ctx);
    expect(local.status).toBe(204);
    const project = await api.fetch(new Request("http://127.0.0.1:8787/api/members", { method: "OPTIONS", headers: { origin: "http://127.0.0.1:4321" } }), env(), ctx);
    expect(project.status).toBe(403);
  });
  it("keeps local CORS and URLs correct when Wrangler rewrites the custom-domain request", async () => {
    const localEnv = { ...env(), LOCAL_API_ORIGIN: "http://127.0.0.1:8787" };
    const response = await api.fetch(new Request(`${apiUrl}/api/config`, { headers: { origin: "http://127.0.0.1:5173" } }), localEnv, ctx);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ appUrl: "http://127.0.0.1:8787" });
    const production = await api.fetch(new Request(`${apiUrl}/api/config`, { headers: { origin: "http://127.0.0.1:5173" } }), env(), ctx);
    expect(production.status).toBe(403);
  });
  it("rejects preflight methods and headers the API does not support", async () => {
    const cases: Record<string, string>[] = [{ "Access-Control-Request-Method": "PUT" }, { "Access-Control-Request-Headers": "x-untrusted-header" }];
    for (const extra of cases) {
      const response = await api.fetch(new Request(`${apiUrl}/api/members`, { method: "OPTIONS", headers: { origin: gest, ...extra } }), env(), ctx);
      expect(response.status).toBe(403);
    }
  });
  it("handles form preflights from the project site", async () => {
    const response = await api.fetch(new Request(`${apiUrl}/api/forms/trasformazioni-in-movimento`, {
      method: "OPTIONS", headers: { origin: projects },
    }), env(), ctx);
    expect(response.status).toBe(204);
    expect(response.headers.get("Access-Control-Allow-Origin")).toBe(projects);
  });
  it("routes Gest requests and publishes the new MCP API origin", async () => {
    const response = await api.fetch(new Request(`${apiUrl}/api/health`, {
      headers: { origin: gest },
    }), env(), ctx);
    expect(await response.json()).toEqual({ ok: true });
    expect(response.headers.get("Access-Control-Allow-Origin")).toBe(gest);
    const config = await api.fetch(new Request(`${apiUrl}/api/config`, { headers: { origin: gest } }), env(), ctx);
    expect(await config.json()).toEqual({ appUrl: apiUrl });
    const page = await api.fetch(new Request(`${apiUrl}/login`), env(), ctx);
    expect(page.status).toBe(404);
  });
  it("routes public forms and returns visitors to the Pages site", async () => {
    const response = await api.fetch(new Request(`${apiUrl}/api/forms/trasformazioni-in-movimento`, {
      method: "POST",
      headers: { origin: projects, "cf-connecting-ip": "192.0.2.1" },
    }), env(), ctx);
    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toBe(`${projects}/trasformazioni-in-movimento/?esito=campi#iscrizione`);
    expect(response.headers.get("Access-Control-Allow-Origin")).toBe(projects);
  });
  it("keeps server-to-server MCP requests available without an Origin", async () => {
    const response = await api.fetch(new Request(`${apiUrl}/mcp`, { method: "GET" }), env(), ctx);
    expect(response.status).toBe(405);
    expect(response.headers.get("allow")).toBe("POST");
  });
});
