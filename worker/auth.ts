import { cimd } from "@better-auth/cimd";
import { mcp } from "@better-auth/mcp";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { APIError } from "better-auth/api";
import { jwt } from "better-auth/plugins";
import { createDb, schema } from "./db";
import { isSignupAllowed } from "./domain/access";
import type { Env } from "./env";
import { clientMetadataFetch } from "./mcp/cimd-fetch";

/**
 * Scopes exposed to AI assistants. `members:read` is the minimum an MCP client
 * needs; `members:write` is required by every mutating tool.
 */
export const MCP_SCOPES = ["openid", "profile", "email", "offline_access", "members:read", "members:write"] as const;

export type McpScope = (typeof MCP_SCOPES)[number];

export function mcpResource(env: Env): string {
  return `${env.APP_URL}/mcp`;
}

export function createAuth(env: Env) {
  const db = createDb(env);

  return betterAuth({
    appName: "IAM",
    baseURL: env.APP_URL,
    secret: env.BETTER_AUTH_SECRET,
    trustedOrigins: [env.APP_URL],
    database: drizzleAdapter(db, { provider: "sqlite", schema }),
    emailAndPassword: {
      enabled: true,
      minPasswordLength: 8,
    },
    session: {
      expiresIn: 60 * 60 * 24 * 30,
      updateAge: 60 * 60 * 24,
    },
    databaseHooks: {
      user: {
        create: {
          before: async (user) => {
            if (!isSignupAllowed(env, user.email)) {
              throw new APIError("FORBIDDEN", {
                message: "Registrazione non consentita per questo indirizzo email.",
              });
            }
          },
        },
      },
    },
    plugins: [
      // Access tokens for MCP are JWTs verified through the published JWKS.
      jwt(),
      // OAuth 2.1 authorization server + RFC 9728 protected resource metadata.
      mcp({
        loginPage: "/login",
        consentPage: "/consent",
        resource: mcpResource(env),
        scopes: [...MCP_SCOPES],
        clientRegistrationDefaultScopes: [...MCP_SCOPES],
        // CIMD is the primary registration path. Dynamic registration stays on
        // as a fallback for assistants that do not implement Client ID
        // Metadata Documents yet; every client still needs a human consent.
        allowDynamicClientRegistration: true,
        allowUnauthenticatedClientRegistration: true,
      }),
      // Client ID Metadata Documents (MCP 2026-07-28 client registration).
      cimd({
        fetchClientMetadataResource: clientMetadataFetch,
        metadataProfile: "mcp-2026-07-28",
      }),
    ],
  });
}

export type Auth = ReturnType<typeof createAuth>;

/**
 * One auth instance per HTTP request.
 *
 * The instance cannot be cached across requests: its context initialises via
 * promises, and workerd refuses to settle a promise in a later request than the
 * one that created it (`handle_cross_request_promise_resolution`). The WeakMap
 * keeps every call inside one request on the same instance, so plugins are
 * initialised once per request at most.
 */
const perRequest = new WeakMap<Request, Auth>();

export function getAuth(env: Env, request: Request): Auth {
  const existing = perRequest.get(request);
  if (existing) return existing;

  const auth = createAuth(env);
  perRequest.set(request, auth);
  return auth;
}
