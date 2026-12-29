import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { setTimeout } from "node:timers/promises";
import { localSQL } from "./local-data.mjs";

const API = "http://127.0.0.1:8787";
const GEST = "http://127.0.0.1:5173";
const PROJECT = "http://127.0.0.1:4321";
const INBOX = "http://127.0.0.1:8790";
const tag = `local-check-${Date.now()}`;
const email = `${tag}@example.invalid`;
const password = `${randomBytes(24).toString("base64url")}!a1`;
let cookie = "";
let assertions = 0;

async function call(path, body, { method = body === undefined ? "GET" : "POST", status = 200, auth = true } = {}) {
  const response = await fetch(`${API}${path}`, {
    method, redirect: "manual", signal: AbortSignal.timeout(15000),
    headers: {
      origin: GEST,
      ...(body !== undefined ? { "content-type": "application/json" } : {}),
      ...(auth && cookie ? { cookie } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  assert.equal(response.status, status, `${method} ${path}: expected ${status}, received ${response.status}`);
  assertions++;
  return response;
}
async function json(path, body, options) { return (await call(path, body, options)).json(); }
async function waitForMail(recipient) {
  for (let attempt = 0; attempt < 30; attempt++) {
    const response = await fetch(`${INBOX}/api/messages`);
    assert.equal(response.status, 200);
    const messages = await response.json();
    const message = messages.find(message => message.to.includes(recipient));
    if (message) return message;
    await setTimeout(1000);
  }
  throw new Error("Email did not reach local inbox within 30 seconds.");
}
const signedQuery = url => {
  const params = new URL(url).searchParams;
  const names = new Set(["sig", "ba_param", ...params.getAll("ba_param")]);
  return new URLSearchParams([...params].filter(([key]) => names.has(key))).toString();
};

async function verify() {
  assert.deepEqual(await json("/api/health"), { ok: true });
  assert.equal((await json("/api/config")).appUrl, API, "Refusing to test an API not configured as local.");
  const preflight = await fetch(`${API}/api/auth/sign-in/email`, {
    method: "OPTIONS",
    headers: { origin: GEST, "access-control-request-method": "POST", "access-control-request-headers": "content-type" },
  });
  assert.equal(preflight.status, 204, "Local login preflight");
  assert.equal(preflight.headers.get("access-control-allow-origin"), GEST, "Local login preflight origin");
  assert.equal(preflight.headers.get("access-control-allow-credentials"), "true", "Local login preflight credentials");
  const rejected = await fetch(`${API}/api/auth/sign-in/email`, {
    method: "OPTIONS",
    headers: { origin: "http://attacker.example", "access-control-request-method": "POST" },
  });
  assert.equal(rejected.status, 403, "Local login must reject untrusted origins");
  assert.equal(rejected.headers.get("access-control-allow-origin"), null);
  for (const origin of [GEST, PROJECT, INBOX]) {
    assert.equal((await fetch(origin)).status, 200, `${origin} must be running`);
  }
  await call("/api/members", undefined, { status: 401 });
  const signup = await call("/api/auth/sign-up/email", { name: `Local verification ${tag}`, email, password });
  cookie = signup.headers.getSetCookie().map(value => value.split(";")[0]).join("; ");
  assert.ok(cookie, "Local HTTP sign-up must issue cookies");
  assert.equal((await json("/api/auth/get-session")).user.email, email);

  const member = (await json("/api/members", { name: `Verification ${tag}`, status: "active", ruolo: "socio", joinedAt: "2026-01-01" }, { status: 201 })).member;
  assert.ok((await json(`/api/members?query=${tag}`)).members.some(row => row.id === member.id));
  await json(`/api/members/${member.id}`, { notes: "Local runtime verification" }, { method: "PATCH" });
  const withCard = (await json(`/api/members/${member.id}/cards`, {
    type: "ama", tier: "gold", cardNumber: tag, issuedOn: "2026-01-01", expiresOn: "2027-12-31",
  }, { status: 201 })).member;
  const card = withCard.cards[0];
  await json(`/api/members/${member.id}/cards/${card.id}`, { tier: "silver" }, { method: "PATCH" });
  await json("/api/card-numerators");
  await json("/api/card-numerators/next?type=ama");
  // Use only an unused card type; never alter a copied production counter.
  const numerators = (await json("/api/card-numerators")).numerators;
  const freeType = ["ama", "csen_member", "csen_technician"].find(type => !numerators.some(row => row.cardType === type));
  if (freeType) {
    const numerator = (await json("/api/card-numerators", { type: freeType, value: 9000000 }, { status: 201 })).numerator;
    await json(`/api/card-numerators/${numerator.id}`, { value: 9000001 }, { method: "PATCH" });
    await json(`/api/card-numerators/${numerator.id}`, undefined, { method: "DELETE" });
    await json(`/api/card-numerators/${numerator.id}/restore`, {});
    await json(`/api/card-numerators/${numerator.id}`, undefined, { method: "DELETE" });
  } else console.log("Numerator writes: covered by offline SQLite tests (all local types are already in use).");
  const service = (await json("/api/services", { name: `Verification ${tag}`, category: "training" }, { status: 201 })).service;
  await json(`/api/services/${service.id}`, { description: "Local verification" }, { method: "PATCH" });
  const edition = (await json("/api/editions", { serviceId: service.id, startsOn: "2027-01-28", title: tag }, { status: 201 })).edition;
  await json(`/api/editions/${edition.id}`, { location: "Local" }, { method: "PATCH" });
  const link = (await json(`/api/editions/${edition.id}/links`, { name: "Verification", url: "https://example.invalid/" }, { status: 201 })).link;
  await json(`/api/links/${link.id}`, { description: "Local link" }, { method: "PATCH" });
  await json(`/api/links/${link.id}`, undefined, { method: "DELETE" });
  await json(`/api/links/${link.id}/restore`, {});
  const participation = (await json(`/api/editions/${edition.id}/participations`, { memberId: member.id, contributionKind: "free" }, { status: 201 })).participation;
  await json(`/api/participations/${participation.id}`, { notes: "Local verification" }, { method: "PATCH" });
  await json(`/api/participations/${participation.id}/vat`, {});
  assert.ok((await json(`/api/members/${member.id}/participations`)).participations.some(row => row.id === participation.id));
  await json(`/api/editions/${edition.id}/participations`);
  await call(`/api/editions/${edition.id}`, undefined, { method: "DELETE", status: 400 });
  await json(`/api/editions/${edition.id}?cascade=1`, undefined, { method: "DELETE" });
  await json(`/api/editions/${edition.id}/restore`, {});
  await json(`/api/editions/${edition.id}`, undefined, { method: "DELETE" });
  await json(`/api/services/${service.id}`, undefined, { method: "DELETE" });
  await json(`/api/services/${service.id}/restore`, {});
  await json(`/api/services/${service.id}`, undefined, { method: "DELETE" });
  await json(`/api/members/${member.id}/cards/${card.id}`, undefined, { method: "DELETE" });
  await json(`/api/members/${member.id}`, undefined, { method: "DELETE" });
  await json(`/api/members/${member.id}/restore`, {});
  await json(`/api/members/${member.id}`, undefined, { method: "DELETE" });
  assert.ok((await json("/api/audit")).activity.some(row => row.detail?.includes(tag)));
  console.log("PASS: local sessions, members/cards, catalog/editions/links, participation/VAT, archive/restore and audit.");

  const discovery = await json("/.well-known/oauth-authorization-server/api/auth");
  assert.equal(discovery.issuer, `${API}/api/auth`);
  const verifier = randomBytes(32).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  const registered = await json("/api/auth/oauth2/register", {
    client_name: tag, redirect_uris: ["https://assistant.example/callback"],
    grant_types: ["authorization_code", "refresh_token"], response_types: ["code"], token_endpoint_auth_method: "none",
  }, { status: 201 });
  const query = new URLSearchParams({
    client_id: registered.client_id, response_type: "code", redirect_uri: "https://assistant.example/callback",
    scope: "openid members:read members:write offline_access", resource: `${API}/mcp`,
    code_challenge: challenge, code_challenge_method: "S256", state: tag,
  });
  // Node fetch sends Sec-Fetch-Mode: cors; Better Auth returns its fetch redirect contract.
  const authorize = await json(`/api/auth/oauth2/authorize?${query}`, undefined, { auth: false });
  assert.equal(authorize.redirect, true);
  const login = authorize.url;
  assert.equal(new URL(login).origin, GEST);
  const resumed = await json("/api/auth/sign-in/email", { email, password, oauth_query: signedQuery(login) });
  const consent = new URL(resumed.url);
  assert.equal(consent.origin + consent.pathname, `${GEST}/consent`);
  const approved = await json("/api/auth/oauth2/consent", {
    accept: true, scope: "openid members:read members:write offline_access", oauth_query: signedQuery(consent),
  });
  const callback = new URL(approved.url);
  assert.equal(callback.searchParams.get("state"), tag);
  const tokenResponse = await fetch(`${API}/api/auth/oauth2/token`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "authorization_code", code: callback.searchParams.get("code"), client_id: registered.client_id,
      redirect_uri: "https://assistant.example/callback", code_verifier: verifier, resource: `${API}/mcp`,
    }),
  });
  assert.equal(tokenResponse.status, 200, "OAuth token exchange");
  const token = await tokenResponse.json();
  assert.ok(token.access_token);
  let mcpId = 0;
  async function rpc(method, params) {
    const response = await fetch(`${API}/mcp`, {
      method: "POST", headers: {
        authorization: `Bearer ${token.access_token}`, "content-type": "application/json",
        accept: "application/json, text/event-stream", "mcp-protocol-version": "2025-11-25",
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: ++mcpId, method, params }),
    });
    assert.equal(response.status, 200, `MCP ${method}`);
    const text = await response.text();
    const result = text.startsWith("event:") || text.startsWith("data:")
      ? JSON.parse(text.split("\n").find(line => line.startsWith("data:")).slice(5))
      : JSON.parse(text);
    assert.equal(result.error, undefined, `MCP ${method} JSON-RPC error`);
    return result.result;
  }
  await rpc("initialize", { protocolVersion: "2025-11-25", capabilities: {}, clientInfo: { name: tag, version: "1" } });
  const tools = await rpc("tools/list", {});
  assert.ok(tools.tools.some(tool => tool.name === "members_list"));
  const listed = await rpc("tools/call", { name: "members_list", arguments: { query: tag, includeFormer: true } });
  assert.ok(!listed.isError, "MCP members_list");
  const created = await rpc("tools/call", { name: "members_create", arguments: { name: `MCP ${tag}` } });
  assert.ok(!created.isError, "MCP members_create");
  const mcpMember = JSON.parse(created.content.find(item => item.type === "text").text).member;
  for (const name of ["members_update", "members_delete", "members_restore", "members_delete"]) {
    const result = await rpc("tools/call", { name, arguments: { id: mcpMember.id, ...(name === "members_update" ? { notes: "Local MCP verification" } : {}) } });
    assert.ok(!result.isError, `MCP ${name}`);
  }
  assert.ok((await json("/api/audit")).activity.some(row => row.source === "mcp" && row.detail?.includes(tag)));
  console.log(`PASS: MCP discovery, registration, signed login/consent, PKCE token exchange, initialize and ${tools.tools.length} tools.`);

  const formEmail = `form-${email}`;
  const submit = fields => fetch(`${API}/api/forms/trasformazioni-in-movimento`, {
    method: "POST", redirect: "manual", headers: { origin: PROJECT, "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(fields),
  });
  const fields = { nome: "Local Verification", email: formEmail, privacy: "on", "cf-turnstile-response": "XXXX.DUMMY.TOKEN.XXXX" };
  assert.ok((await submit({ ...fields, privacy: "" })).headers.get("location").includes("esito=campi"));
  const submitted = await submit(fields);
  assert.equal(submitted.headers.get("location"), `${PROJECT}/trasformazioni-in-movimento/grazie/`);
  const mail = await waitForMail(formEmail);
  assert.ok(mail.id.startsWith("local-"));
  assert.ok(mail.html.includes("Local Verification"));
  assert.ok(mail.cc.length === 1);
  const stored = localSQL(`SELECT status, provider_id FROM form_requests WHERE email = '${formEmail}'`);
  assert.deepEqual(stored, [["sent", mail.id]], "Read local form delivery status");
  assert.ok((await submit(fields)).headers.get("location").includes("esito=gia-richiesto"));
  console.log("PASS: real Turnstile Siteverify test response, form consent, duplicate protection, local queue and HTML/text/CC inbox capture.");

  await json("/api/auth/request-password-reset", { email, redirectTo: `${GEST}/reimposta-password` });
  const reset = await waitForMail(email);
  const resetUrl = reset.text.match(/http:\/\/\S+/)?.[0];
  assert.ok(resetUrl?.startsWith(`${API}/api/auth/reset-password/`));
  const redirect = await fetch(resetUrl, { redirect: "manual" });
  assert.equal(redirect.status, 302);
  const target = new URL(redirect.headers.get("location"));
  assert.equal(target.origin, GEST);
  await json("/api/auth/reset-password", { token: target.searchParams.get("token"), newPassword: `${password}changed` });
  assert.equal(await json("/api/auth/get-session"), null, "Password reset must revoke previous sessions");
  await call("/api/auth/sign-in/email", { email, password }, { status: 401 });
  await json("/api/auth/sign-in/email", { email, password: `${password}changed` });
  console.log("PASS: reset email capture, local redirect, password change, old-password rejection and session revocation.");
  const scheduled = await fetch(`${API}/cdn-cgi/local/scheduled?cron=${encodeURIComponent("*/5 * * * *")}`);
  assert.equal(scheduled.status, 200, "Local scheduled handler");
  console.log(`PASS: cron recovery trigger. ${assertions} HTTP status assertions. Synthetic local records are tagged ${tag}; no production writes or real emails.`);
}

verify().catch(error => { console.error(error.message); process.exitCode = 1; });
