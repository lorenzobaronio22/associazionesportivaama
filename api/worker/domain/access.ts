import type { Env } from "../env";

/** A local origin is development, not the deployed app. */
export function isLocalAppUrl(appUrl: string): boolean {
  return appUrl.startsWith("http://localhost") || appUrl.startsWith("http://127.0.0.1");
}

/**
 * Who may create an account.
 *
 * Local development accepts any address so the app is testable immediately.
 * Everywhere else only the addresses listed in `ALLOWED_EMAILS` can sign up,
 * and an empty list closes sign-up entirely.
 */
export function isSignupAllowed(env: Env, email: string): boolean {
  const isLocal = isLocalAppUrl(env.APP_URL);
  const allowed = env.ALLOWED_EMAILS.split(",")
    .map((value) => value.trim().toLowerCase())
    .filter(Boolean);

  if (allowed.length === 0) return isLocal;
  return allowed.includes(email.trim().toLowerCase());
}
