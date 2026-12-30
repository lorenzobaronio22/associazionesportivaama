import { requireMcpAuth } from "@better-auth/mcp";
import { createMcpHandler } from "@modelcontextprotocol/server";
import { Hono, type Context, type ErrorHandler, type NotFoundHandler } from "hono";
import { HTTPException } from "hono/http-exception";
import { getAuth, mcpResource } from "./auth";
import { createDb } from "./db";
import { DomainError } from "./domain/errors";
import { activeTrace, errorName, log, optionalTracing } from "../src/observability";
import { buildServer } from "./mcp/server";
import { auditRoutes } from "./routes/audit";
import { catalogRoutes } from "./routes/catalog";
import { domainStatus } from "./routes/http";
import { membersRoutes } from "./routes/members";
import { numeratorRoutes } from "./routes/numerators";
import { participationRoutes } from "./routes/participations";
import type { AppContext } from "./types";

const NOT_FOUND_MESSAGE = "Risorsa non trovata.";
const INTERNAL_ERROR_MESSAGE = "Errore interno del server.";
const METHOD_NOT_ALLOWED_MESSAGE = "Metodo non consentito.";

/**
 * Hono's own reason phrases are English, so they are never sent to a client:
 * the Italian default for the status replaces them.
 */
const HONO_DEFAULT_MESSAGES = new Set([
  "Bad Request",
  "Unauthorized",
  "Forbidden",
  "Not Found",
  "Method Not Allowed",
  "Conflict",
  "Unprocessable Entity",
  "Too Many Requests",
  "Internal Server Error",
  "Not Implemented",
  "Bad Gateway",
  "Service Unavailable",
  "Gateway Timeout",
]);

/** Italian message for a status whose `HTTPException` carries no usable message. */
const STATUS_MESSAGES: Record<number, string> = {
  400: "Richiesta non valida.",
  401: "Autenticazione richiesta.",
  403: "Operazione non consentita.",
  404: NOT_FOUND_MESSAGE,
  405: METHOD_NOT_ALLOWED_MESSAGE,
  409: "Operazione in conflitto con lo stato attuale.",
  422: "Dati non validi.",
  429: "Troppe richieste. Riprova più tardi.",
};

/**
 * A custom message is kept; Hono's English default (or a missing message) is
 * replaced, because the Italian text is the API contract.
 */
function httpExceptionMessage(error: HTTPException): string {
  const message = error.message.trim();
  if (message && !HONO_DEFAULT_MESSAGES.has(message) && !/^\d{3}\b/.test(message)) {
    return message;
  }
  return STATUS_MESSAGES[error.status] ?? (error.status >= 500 ? INTERNAL_ERROR_MESSAGE : "Richiesta non riuscita.");
}

function requestTracing(c: Context<AppContext>): Tracing | undefined {
  return optionalTracing(() => (c.executionCtx as unknown as { tracing?: Tracing }).tracing);
}

/** Every failure answers JSON `{ message }`, so no `/api` client falls back to text. */
export const onError: ErrorHandler<AppContext> = (error, c) => {
  const tracing = requestTracing(c);
  if (error instanceof HTTPException) {
    if (error.status >= 500) {
      log("error", "http.request.error", {
        ...activeTrace(tracing),
        http_status: error.status,
        error_name: errorName(error),
      });
    }
    // A handler may have built its own body; `getResponse()` would render a
    // bare exception as plain text, so only the no-`res` case is rebuilt.
    if (error.res) return error.getResponse();
    return c.json({ message: httpExceptionMessage(error) }, error.status);
  }

  // Every deliberate domain failure becomes 404 or 400 here, with the domain's
  // Italian message: no route needs to catch or map it.
  if (error instanceof DomainError) {
    return c.json({ message: error.message }, domainStatus(error));
  }

  log("error", "http.request.error", {
    ...activeTrace(tracing),
    http_status: 500,
    error_name: errorName(error),
  });
  // Never echo the thrown text: it can carry SQL, table names or user data.
  return c.json({ message: INTERNAL_ERROR_MESSAGE }, 500);
};

/** The API surface, including the bare `/api` prefix that has no trailing slash. */
const isApiPath = (path: string) => path === "/api" || path.startsWith("/api/");

/** Hono path patterns (`:param` segments) compiled once per registered path. */
const routePatterns = new Map<string, RegExp>();

function matchesRoute(routePath: string, path: string): boolean {
  let pattern = routePatterns.get(routePath);
  if (!pattern) {
    const source = routePath.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/:([A-Za-z0-9_]+)/g, "[^/]+");
    pattern = new RegExp(`^${source}$`);
    routePatterns.set(routePath, pattern);
  }
  return pattern.test(path);
}

/**
 * Methods registered on the same path, for a request the router could not
 * answer. Derived from `app.routes` so a new route is picked up without a
 * hand-maintained list, which would drift.
 */
function allowedMethodsFor(method: string, path: string): string[] {
  const allowed = new Set<string>();
  for (const route of app.routes) {
    // Wildcards are middleware and catch-alls, not resources; `ALL` is not a
    // method a client can send.
    if (route.method === "ALL" || route.path.includes("*")) continue;
    if (route.method !== method && matchesRoute(route.path, path)) allowed.add(route.method);
  }
  return [...allowed].sort();
}

export const notFound: NotFoundHandler<AppContext> = (c) => {
  if (isApiPath(c.req.path)) {
    const allow = allowedMethodsFor(c.req.method, c.req.path);
    if (allow.length > 0) {
      return c.json({ message: METHOD_NOT_ALLOWED_MESSAGE }, 405, { allow: allow.join(",") });
    }
    return c.json({ message: NOT_FOUND_MESSAGE }, 404);
  }
  // The two clients are served by static Workers, never by this API Worker.
  return c.json({ message: NOT_FOUND_MESSAGE }, 404);
};

/**
 * Runs a task after the response is sent. `sendResetPassword` uses it so that a
 * known address and an unknown one answer in the same time: an awaited send
 * would be a timing oracle for which accounts exist.
 */
function backgroundTasks(c: Context<AppContext>): (task: Promise<unknown>) => void {
  try {
    const executionCtx = c.executionCtx;
    return (task) => executionCtx.waitUntil(task);
  } catch {
    // No execution context (a bare `app.request()` in a test): the promise
    // still runs, it just is not kept alive after the response.
    return (task) => void task;
  }
}

const app = new Hono<AppContext>();

app.onError(onError);

app.use("/api/*", async (c, next) => {
  c.set("db", createDb(c.env));
  c.set("auth", getAuth(c.env, c.req.raw, backgroundTasks(c), requestTracing(c)));
  await next();
});

// Better Auth: sessions for the web UI, OAuth 2.1 for MCP clients.
app.on(["GET", "POST"], "/api/auth/*", async (c) => {
  const response = await getAuth(c.env, c.req.raw).handler(c.req.raw);
  // Better Auth answers an unknown auth path with an empty 404; every `/api`
  // failure answers JSON `{ message }`, this one included.
  if (response.status === 404 && response.headers.get("content-type") === null) {
    return c.json({ message: NOT_FOUND_MESSAGE }, 404);
  }
  return response;
});

app.route("/api/members", membersRoutes);
app.route("/api/card-numerators", numeratorRoutes);
app.route("/api/audit", auditRoutes);
app.route("/api", catalogRoutes);
app.route("/api", participationRoutes);

app.get("/api/health", (c) => c.json({ ok: true }));

// The public origin the SPA shows to the user, so no page hardcodes it.
app.get("/api/config", (c) => c.json({ appUrl: c.env.APP_URL }));

// Unknown API paths answer JSON. `app.notFound` alone cannot cover them: the
// `app.all("*")` at the end matches every path, so Hono never reaches its
// not-found handler. This route catches what the API routes above did not.
// The wildcard needs a segment, so the bare prefix is registered separately.
app.all("/api", notFound);
app.all("/api/*", notFound);

/**
 * RFC 9728 discovery. Clients normally read the `resource_metadata` URL from
 * the 401 challenge, but the spec'd root probe is also answered: path-style
 * metadata is served under the auth base path, so a 404 at the root is retried
 * there.
 */
app.get("/.well-known/*", async (c) => {
  const auth = getAuth(c.env, c.req.raw, undefined, requestTracing(c));
  const direct = await auth.handler(c.req.raw);
  if (direct.status !== 404) return direct;

  const url = new URL(c.req.url);
  url.pathname = `/api/auth${url.pathname}`;
  return auth.handler(new Request(url.toString(), c.req.raw));
});

async function handleMcpPost(c: Context<AppContext>) {
  const auth = getAuth(c.env, c.req.raw, undefined, requestTracing(c));

  const handle = requireMcpAuth(
    auth,
    async (request, claims) => {
      const scopes = new Set(String(claims.scope ?? "").split(" ").filter(Boolean));
      const server = buildServer(c.env, {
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
      resource: mcpResource(c.env),
      requiredScopes: ["members:read"],
      challengeScopes: ["members:read", "members:write"],
    },
  );

  return handle(c.req.raw);
}

/**
 * POST is the MCP transport; every other method gets the same 405 instead of
 * falling through to the asset catch-all, which would answer 200 with the SPA.
 */
app.all("/mcp", (c) =>
  c.req.method === "POST"
    ? handleMcpPost(c)
    : new Response("Metodo non consentito: usa POST.", { status: 405, headers: { allow: "POST" } }),
);

// Paths no route matches at all (non-API included) go through the same handler.
app.notFound(notFound);

export default app;
