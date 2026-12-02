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
  /** Sender of transactional email, e.g. `IAM <no-reply@mail.example.com>`. */
  EMAIL_FROM: string;
  /**
   * Workers `send_email` binding. Optional so node tests, and any runtime where
   * the binding is missing, still typecheck: `sendEmail` handles its absence.
   */
  EMAIL?: SendEmail;
}
