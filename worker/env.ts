/**
 * Cloudflare bindings and non-secret runtime configuration.
 * `wrangler types` generates the ambient `D1Database`/`Fetcher` types.
 */
export interface Env {
  DB: D1Database;
  ASSETS: Fetcher;
  /** Public origin of the app. Also the OAuth issuer and the MCP resource base. */
  APP_URL: string;
  /** Comma-separated emails allowed to sign up. Empty disables sign-up outside localhost. */
  ALLOWED_EMAILS: string;
  BETTER_AUTH_SECRET: string;
}
