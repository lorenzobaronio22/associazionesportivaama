/**
 * Static Better Auth config used exclusively by `npm run db:generate-auth` to
 * emit the auth tables for Drizzle. It never runs in the Worker: the real
 * instance is created per isolate in `worker/auth.ts` from the D1 binding.
 */
import { cimd } from "@better-auth/cimd";
import { mcp } from "@better-auth/mcp";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { jwt } from "better-auth/plugins";

export const auth = betterAuth({
  baseURL: "http://127.0.0.1:8787",
  secret: "schema-generation-only-secret-0123456789",
  database: drizzleAdapter({} as never, { provider: "sqlite" }),
  plugins: [
    jwt(),
    mcp({
      loginPage: "http://127.0.0.1:5173/login",
      consentPage: "http://127.0.0.1:5173/consent",
      resource: "http://127.0.0.1:8787/mcp",
      scopes: ["openid", "profile", "email", "offline_access", "members:read", "members:write"],
    }),
    cimd({
      metadataProfile: "mcp-2026-07-28",
      fetchClientMetadataResource: async () => new Response("{}", { headers: { "content-type": "application/json" } }),
    }),
  ],
});
