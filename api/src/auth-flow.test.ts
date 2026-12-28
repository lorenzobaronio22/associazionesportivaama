import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import api from "./index";
import { openMemoryDb } from "../worker/test/d1-memory";
import { sendEmail } from "../worker/email";

vi.mock("../worker/email", () => ({ sendEmail: vi.fn(async () => ({ delivered: true })) }));

const host = "https://api.associazionesportivaama.org";
const client = "https://gest.associazionesportivaama.org";
const ctx = { waitUntil: () => {} } as unknown as ExecutionContext;
let db: ReturnType<typeof openMemoryDb>;
let env: Parameters<typeof api.fetch>[1];

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-28T12:00:00Z"));
  db = openMemoryDb();
  env = {
    DB: db.binding,
    BETTER_AUTH_SECRET: "test-secret-only-for-memory-tests-32-characters",
    ALLOWED_EMAILS: "test@example.com",
  } as Parameters<typeof api.fetch>[1];
  vi.mocked(sendEmail).mockClear();
});
afterEach(() => { db.close(); vi.useRealTimers(); });

async function call(path: string, body?: object, cookie?: string) {
  return api.fetch(new Request(`${host}${path}`, {
    method: body ? "POST" : "GET",
    headers: { origin: client, ...(body ? { "content-type": "application/json" } : {}), ...(cookie ? { cookie } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  }), env, ctx);
}
async function signup() {
  const response = await call("/api/auth/sign-up/email", {
    name: "Test", email: "test@example.com", password: "Password-123456!",
  });
  expect(response.status).toBe(200);
  return response;
}
function cookieFrom(response: Response) {
  return response.headers.getSetCookie().map((value) => value.split(";")[0]).join("; ");
}

describe("cross-origin Better Auth", () => {
  it("issues secure, host-only cookies and accepts them on a credentialed API call", async () => {
    const response = await signup();
    expect(response.headers.get("Access-Control-Allow-Origin")).toBe(client);
    expect(response.headers.get("Access-Control-Allow-Credentials")).toBe("true");
    const cookies = response.headers.getSetCookie().join("\n");
    expect(cookies.toLowerCase()).toContain("httponly");
    expect(cookies.toLowerCase()).toContain("secure");
    expect(cookies.toLowerCase()).not.toContain("domain=");
    const session = await call("/api/auth/get-session", undefined, cookieFrom(response));
    expect(session.status).toBe(200);
    expect(await session.json()).toMatchObject({ user: { email: "test@example.com" } });
  });
  it("keeps the signup allowlist closed without configured addresses", async () => {
    env.ALLOWED_EMAILS = "";
    const response = await call("/api/auth/sign-up/email", { name: "Test", email: "test@example.com", password: "Password-123456!" });
    expect(response.status).toBe(403);
  });
  it("mails a reset link on the API and redirects back to the management client", async () => {
    await signup();
    const requested = await call("/api/auth/request-password-reset", { email: "test@example.com", redirectTo: `${client}/reimposta-password` });
    expect(requested.status).toBe(200);
    expect(sendEmail).toHaveBeenCalledOnce();
    const content = vi.mocked(sendEmail).mock.calls[0][1];
    const link = content.text.match(/https:\/\/\S+/)?.[0];
    expect(link).toBeDefined();
    expect(link).toContain(`${host}/api/auth/reset-password/`);
    const response = await api.fetch(new Request(link!), env, ctx);
    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toContain(`${client}/reimposta-password?token=`);
  });
  it("sends MCP users to the client login and consent pages without losing signed parameters", async () => {
    await signup();
    const registered = await call("/api/auth/oauth2/register", {
      client_name: "Test assistant", redirect_uris: ["https://assistant.example/callback"],
      grant_types: ["authorization_code", "refresh_token"], response_types: ["code"], token_endpoint_auth_method: "none",
    });
    expect(registered.status).toBe(201);
    const { client_id } = await registered.json() as { client_id: string };
    const query = new URLSearchParams({
      client_id, response_type: "code", redirect_uri: "https://assistant.example/callback",
      scope: "openid members:read", resource: `${host}/mcp`,
      code_challenge: "a".repeat(43), code_challenge_method: "S256", state: "test-state",
    });
    const authorize = await call(`/api/auth/oauth2/authorize?${query}`);
    expect(authorize.status).toBe(302);
    const login = new URL(authorize.headers.get("location")!);
    expect(login.origin + login.pathname).toBe(`${client}/login`);
    expect(login.searchParams.has("sig")).toBe(true);
    const signed = new Set(["sig", "ba_param", ...login.searchParams.getAll("ba_param")]);
    const oauth_query = new URLSearchParams([...login.searchParams].filter(([key]) => signed.has(key))).toString();
    const resumed = await call("/api/auth/sign-in/email", { email: "test@example.com", password: "Password-123456!", oauth_query });
    expect(resumed.status).toBe(200);
    const continuation = await resumed.json() as { redirect: boolean; url: string };
    expect(continuation.redirect).toBe(true);
    const consent = new URL(continuation.url);
    expect(consent.origin + consent.pathname).toBe(`${client}/consent`);
    expect(consent.searchParams.has("sig")).toBe(true);
    const consentNames = new Set(["sig", "ba_param", ...consent.searchParams.getAll("ba_param")]);
    const approved = await call("/api/auth/oauth2/consent", {
      accept: true, scope: "openid members:read",
      oauth_query: new URLSearchParams([...consent.searchParams].filter(([key]) => consentNames.has(key))).toString(),
    }, cookieFrom(resumed));
    expect(approved.status).toBe(200);
    const callback = new URL((await approved.json() as { url: string }).url);
    expect(callback.origin + callback.pathname).toBe("https://assistant.example/callback");
    expect(callback.searchParams.get("state")).toBe("test-state");
    expect(callback.searchParams.get("iss")).toContain(host);
    expect(callback.searchParams.has("code")).toBe(true);
  });
  it("publishes discovery metadata on the new API host", async () => {
    const response = await api.fetch(new Request(`${host}/.well-known/oauth-authorization-server/api/auth`), env, ctx);
    expect(response.status).toBe(200);
    const metadata = await response.json() as { issuer: string; authorization_endpoint: string };
    expect(metadata.issuer).toContain(host);
    expect(metadata.authorization_endpoint).toBe(`${host}/api/auth/oauth2/authorize`);
  });
});
