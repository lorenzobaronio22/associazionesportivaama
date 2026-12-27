/**
 * Cloudflare bindings, runtime configuration and secrets.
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
  /** Sender of transactional email, e.g. `IAM <no-reply@mail.example.com>`. It must be on a domain verified in Resend. */
  EMAIL_FROM: string;
  /**
   * Resend API key (`re_…`). Optional so node tests, and any runtime where the
   * secret is missing, still typecheck: `sendEmail` handles its absence.
   */
  RESEND_API_KEY?: string;
}
