import gest from "../worker/index";
import forms from "../forms/src/index";
import type { Env } from "../worker/env";
import { API_ORIGIN, EMAIL_FROM, allowedBrowserOrigin, isLocalOrigin } from "./origins";
import { errorName, log, optionalTracing, withSpan } from "./observability";

type ApiEnv = Env & Parameters<typeof forms.fetch>[1];
const METHODS = ["GET", "POST", "PATCH", "DELETE", "OPTIONS"];
const HEADERS = ["content-type", "authorization", "mcp-protocol-version", "mcp-session-id", "last-event-id", "dpop"];

async function handle(request: Request, env: ApiEnv, ctx: ExecutionContext): Promise<Response> {
  let url = new URL(request.url);
  // The local runtime can rewrite requests to the production custom domain.
  // Only the dev command supplies this binding; headers cannot enable it.
  if (env.LOCAL_API_ORIGIN && isLocalOrigin(env.LOCAL_API_ORIGIN)) {
    url = new URL(`${url.pathname}${url.search}`, env.LOCAL_API_ORIGIN);
    request = new Request(url.toString(), request);
  }
  const origin = request.headers.get("origin");
  // Browsers have a finite allowlist; MCP clients do not send Origin.
  if (origin && !allowedBrowserOrigin(origin, url)) {
    return Response.json({ message: "Origine non consentita." }, { status: 403, headers: { Vary: "Origin" } });
  }
  if (request.method === "OPTIONS" && origin) {
    const method = request.headers.get("Access-Control-Request-Method");
    const headers = (request.headers.get("Access-Control-Request-Headers") ?? "").toLowerCase().split(",").map((value) => value.trim()).filter(Boolean);
    if ((method && !METHODS.includes(method)) || headers.some((header) => !HEADERS.includes(header))) {
      return new Response(null, { status: 403, headers: { Vary: "Origin" } });
    }
    return new Response(null, {
      status: 204,
      headers: {
        "Access-Control-Allow-Origin": origin,
        "Access-Control-Allow-Credentials": "true",
        "Access-Control-Allow-Methods": METHODS.join(", "),
        "Access-Control-Allow-Headers": HEADERS.join(", "),
        "Vary": "Origin, Access-Control-Request-Method, Access-Control-Request-Headers",
      },
    });
  }
  const local = isLocalOrigin(url.origin);
  const configured: ApiEnv = {
    ...env,
    APP_URL: local ? url.origin : API_ORIGIN,
    EMAIL_FROM,
    // Omit the allowlist rather than accidentally opening Gest sign-up.
    ALLOWED_EMAILS: env.ALLOWED_EMAILS ?? "",
  };
  const result = url.pathname.startsWith("/api/forms/")
    ? await forms.fetch(request, configured, ctx)
    : await gest.fetch(request, configured, ctx);
  const response = new Response(result.body, result);
  if (origin) {
    response.headers.set("Access-Control-Allow-Origin", origin);
    response.headers.set("Access-Control-Allow-Credentials", "true");
    response.headers.set("Access-Control-Expose-Headers", "WWW-Authenticate, MCP-Session-Id, DPoP-Nonce");
  }
  response.headers.append("Vary", "Origin");
  return response;
}

// There is only one deployed Worker and one D1 database. Form requests live in
// their own table in that database and share this Worker's route, Resend secret
// and lifecycle handlers.
export default {
  async fetch(request: Request, env: ApiEnv, ctx: ExecutionContext) {
    const tracing = optionalTracing(() => ctx.tracing);
    const path = new URL(request.url).pathname;
    return await withSpan(tracing, "http.request", {
      "http.request.method": request.method,
      "url.path": path,
    }, async (span, trace) => {
      const started = Date.now();
      try {
        const response = await handle(request, env, ctx);
        span?.setAttribute("http.response.status_code", response.status);
        log("info", "http.request.completed", {
          ...trace,
          http_method: request.method,
          http_path: path,
          http_status: response.status,
          duration_ms: Date.now() - started,
        });
        return response;
      } catch (error) {
        log("error", "http.request.failed", {
          ...trace,
          http_method: request.method,
          http_path: path,
          error_name: errorName(error),
          duration_ms: Date.now() - started,
        });
        throw error;
      }
    });
  },
  queue: forms.queue,
  scheduled: forms.scheduled,
};
