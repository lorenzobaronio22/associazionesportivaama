/**
 * Cloudflare bindings, runtime configuration and secrets.
 * `cf workers types` generates the ambient `D1Database`/`Fetcher` types.
 */
export interface Env {
  LOCAL_API_ORIGIN?: string;
  LOCAL_EMAIL_ORIGIN?: string;
  DB: D1Database;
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
