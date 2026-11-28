import type { Env } from "../env";

/**
 * Who may create an account.
 *
 * Local development accepts any address so the app is testable immediately.
 * Everywhere else only the addresses listed in `ALLOWED_EMAILS` can sign up,
 * and an empty list closes sign-up entirely.
 */
export function isSignupAllowed(env: Env, email: string): boolean {
  const isLocal = env.APP_URL.startsWith("http://localhost") || env.APP_URL.startsWith("http://127.0.0.1");
  const allowed = env.ALLOWED_EMAILS.split(",")
    .map((value) => value.trim().toLowerCase())
    .filter(Boolean);

  if (allowed.length === 0) return isLocal;
  return allowed.includes(email.trim().toLowerCase());
}
