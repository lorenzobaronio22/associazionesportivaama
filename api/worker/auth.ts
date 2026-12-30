import { cimd } from "@better-auth/cimd";
import { mcp } from "@better-auth/mcp";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { APIError } from "better-auth/api";
import { jwt } from "better-auth/plugins";
import { createDb, schema } from "./db";
import { isSignupAllowed } from "./domain/access";
import { RESET_TOKEN_MINUTES, resetPasswordEmail } from "./domain/email-templates";
import { PASSWORD_MIN_LENGTH } from "./domain/password-rules";
import { sendEmail } from "./email";
import type { Env } from "./env";
import { clientMetadataFetch } from "./mcp/cimd-fetch";
import { managementOrigin, trustedManagementOrigins } from "../src/origins";

/**
 * Scopes exposed to AI assistants. `members:read` is the minimum an MCP client
 * needs; `members:write` is required by every mutating tool.
 */
export const MCP_SCOPES = ["openid", "profile", "email", "offline_access", "members:read", "members:write"] as const;

export type McpScope = (typeof MCP_SCOPES)[number];

export function mcpResource(env: Env): string {
  return `${env.APP_URL}/mcp`;
}

/** Hands a task to the runtime so it can finish after the response is sent. */
export type BackgroundTask = (task: Promise<unknown>) => void;

export function createAuth(env: Env, background?: BackgroundTask, tracing?: Tracing) {
  const db = createDb(env);

  return betterAuth({
    appName: "Gest",
    baseURL: env.APP_URL,
    secret: env.BETTER_AUTH_SECRET,
    trustedOrigins: trustedManagementOrigins(env.APP_URL),
    // The HTTPS sibling clients are same-site. Keep credentials host-only to
    // the API rather than sharing Gest cookies with every association subdomain.
    advanced: { useSecureCookies: env.APP_URL.startsWith("https://") },
    database: drizzleAdapter(db, { provider: "sqlite", schema }),
    emailAndPassword: {
      enabled: true,
      minPasswordLength: PASSWORD_MIN_LENGTH,
      // The emailed link is the only way back in, so it stays short-lived, and
      // Better Auth spends the token when the password is changed.
      resetPasswordTokenExpiresIn: RESET_TOKEN_MINUTES * 60,
      // A reset means someone else may know the old password: every browser
      // session is dropped when the new one is saved.
      revokeSessionsOnPasswordReset: true,
      sendResetPassword: async ({ user, url }) => {
        // The reply must look identical whether or not the address exists, and
        // waiting for the mail would make the two cases take different times.
        const task = sendEmail(env, { to: user.email, ...resetPasswordEmail(url) }, tracing);
        if (background) background(task);
        else await task;
      },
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
        loginPage: `${managementOrigin(env.APP_URL)}/login`,
        consentPage: `${managementOrigin(env.APP_URL)}/consent`,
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
 *
 * `background` is honoured on the first call for a request only, which is fine:
 * the `/api/*` middleware creates the instance before any route can ask for it.
 */
const perRequest = new WeakMap<Request, Auth>();

export function getAuth(env: Env, request: Request, background?: BackgroundTask, tracing?: Tracing): Auth {
  const existing = perRequest.get(request);
  if (existing) return existing;

  const auth = createAuth(env, background, tracing);
  perRequest.set(request, auth);
  return auth;
}
