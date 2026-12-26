import { GENERIC_ERROR, normalizeEmail } from "./member-rules";
import { PASSWORD_TOO_SHORT } from "./password-rules";

/**
 * The sign-in, sign-up and password-reset error text, in Italian. Better Auth
 * answers in English with a stable code, so the login page maps the code it
 * knows and never shows the bare message. The sign-up allowlist refusal is
 * ours: its Italian message comes from worker/auth.ts and passes through.
 *
 * Nothing here touches the database, the request or the environment, so it is
 * unit-testable in plain node and safe to import from the SPA.
 */
export interface AuthFailure {
  code?: string | null;
  status?: number | null;
  message?: string | null;
}

export const INVALID_CREDENTIALS = "Email o password non corretti.";
export const EMAIL_ALREADY_USED =
  "Esiste già un account con questa email. Accedi oppure usa un altro indirizzo.";
export const TOO_MANY_ATTEMPTS = "Troppe richieste. Riprova tra qualche minuto.";
export const SIGN_IN_FAILED = "Accesso non riuscito. Riprova più tardi.";
export const SIGN_UP_FAILED = "Registrazione non riuscita. Riprova più tardi.";
export const EMAIL_REQUIRED = "Inserisci la tua email.";
export const RESET_REQUEST_FAILED = "Invio non riuscito. Riprova più tardi.";
export const INVALID_RESET_LINK = "Il link è scaduto o è già stato usato. Richiedine uno nuovo.";
export const RESET_FAILED = "Reimpostazione non riuscita. Riprova più tardi.";

/**
 * The email field of the auth forms: same rule and messages as the member
 * email, with an explicit message for an empty field. Returns null when the
 * value is accepted.
 */
export function emailFieldError(email: string): string | null {
  if (!email.trim()) return EMAIL_REQUIRED;
  try {
    normalizeEmail(email);
    return null;
  } catch (error) {
    return error instanceof Error ? error.message : GENERIC_ERROR;
  }
}

/** Codes Better Auth uses when the email or the password does not match. */
const CREDENTIAL_CODES = new Set([
  "INVALID_EMAIL_OR_PASSWORD",
  "INVALID_PASSWORD",
  "USER_NOT_FOUND",
  "CREDENTIAL_ACCOUNT_NOT_FOUND",
  "INVALID_EMAIL",
  "INVALID_USER",
]);

export function authErrorMessage(error: AuthFailure, mode: "signin" | "signup"): string {
  if (error.status === 429) return TOO_MANY_ATTEMPTS;

  if (mode === "signin") {
    return error.code && CREDENTIAL_CODES.has(error.code)
      ? INVALID_CREDENTIALS
      : SIGN_IN_FAILED;
  }

  if (error.code === "USER_ALREADY_EXISTS" || error.code === "USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL") {
    return EMAIL_ALREADY_USED;
  }
  if (error.code === "PASSWORD_TOO_SHORT") return PASSWORD_TOO_SHORT;
  // The sign-up allowlist refusal is thrown by worker/auth.ts with its own
  // Italian text, and Better Auth sends it as a 403 without a code.
  if (error.status === 403 && error.message) return error.message;
  return SIGN_UP_FAILED;
}
