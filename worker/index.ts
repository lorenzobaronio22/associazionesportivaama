import { requireMcpAuth } from "@better-auth/mcp";
import { createMcpHandler } from "@modelcontextprotocol/server";
import { Hono } from "hono";
import { getAuth, mcpResource } from "./auth";
import type { Env } from "./env";
import { buildServer } from "./mcp/server";
import { auditRoutes } from "./routes/audit";
import { catalogRoutes } from "./routes/catalog";
import { membersRoutes } from "./routes/members";
import { participationRoutes } from "./routes/participations";
import type { AppContext } from "./types";

const app = new Hono<AppContext>();

app.use("/api/*", async (c, next) => {
  c.set("auth", getAuth(c.env, c.req.raw));
  await next();
});

// Better Auth: sessions for the web UI, OAuth 2.1 for MCP clients.
app.on(["GET", "POST"], "/api/auth/*", (c) => getAuth(c.env, c.req.raw).handler(c.req.raw));

app.route("/api/members", membersRoutes);
app.route("/api/audit", auditRoutes);
app.route("/api", catalogRoutes);
app.route("/api", participationRoutes);

app.get("/api/health", (c) => c.json({ ok: true }));

/**
 * RFC 9728 discovery. Clients normally read the `resource_metadata` URL from
 * the 401 challenge, but the spec'd root probe is also answered: path-style
 * metadata is served under the auth base path, so a 404 at the root is retried
 * there.
 */
app.get("/.well-known/*", async (c) => {
  const auth = getAuth(c.env, c.req.raw);
  const direct = await auth.handler(c.req.raw);
  if (direct.status !== 404) return direct;

  const url = new URL(c.req.url);
  url.pathname = `/api/auth${url.pathname}`;
  return auth.handler(new Request(url.toString(), c.req.raw));
});

app.post("/mcp", async (c) => {
  const auth = getAuth(c.env, c.req.raw);

  const handle = requireMcpAuth(
    auth,
    async (request, claims) => {
      const scopes = new Set(String(claims.scope ?? "").split(" ").filter(Boolean));
      const server = buildServer(c.env as Env, {
        userId: claims.sub ?? null,
        userLabel: String(claims.email ?? claims.sub ?? "assistente AI"),
        clientId: String(claims.client_id ?? claims.azp ?? "sconosciuto"),
        scopes,
      });
      const handler = createMcpHandler(() => server, { legacy: "stateless" });
      return handler.fetch(request);
    },
    {
      // Without this the audience defaults to the auth base URL, and every
      // token issued for the /mcp resource would be rejected.
      resource: mcpResource(c.env as Env),
      requiredScopes: ["members:read"],
      challengeScopes: ["members:read", "members:write"],
    },
  );

  return handle(c.req.raw);
});

app.get("/mcp", () => new Response("Metodo non consentito: usa POST.", { status: 405, headers: { allow: "POST" } }));

// Everything else is the single-page app (assets are usually served before the
// Worker; this keeps direct hits working too).
app.all("*", (c) => c.env.ASSETS.fetch(c.req.raw));

export default app;
