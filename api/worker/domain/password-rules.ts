/**
 * The password floor, in one place: the sign-up form, the reset form and the
 * auth configuration read it, so they cannot drift apart.
 *
 * Nothing here touches the database, the request or the environment, so it is
 * unit-testable in plain node and safe to import from the SPA.
 */
export const PASSWORD_MIN_LENGTH = 8;

/** The API contract string: the SPA shows it verbatim under the field. */
export const PASSWORD_TOO_SHORT = `La password deve avere almeno ${PASSWORD_MIN_LENGTH} caratteri.`;

export function isPasswordLongEnough(password: string): boolean {
  return password.length >= PASSWORD_MIN_LENGTH;
}
