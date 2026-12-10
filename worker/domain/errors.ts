/**
 * The error family every aggregate raises on purpose. The message is the
 * Italian text the SPA and the MCP clients show verbatim, so the routes map the
 * type to an HTTP status and pass the message through untouched.
 *
 * `MemberError` (member validation) extends this, so a single `instanceof`
 * check in the routes covers members, the catalogue and participations.
 */
export class DomainError extends Error {
  constructor(message: string) {
    super(message);
    this.name = new.target.name;
  }
}

/** A referenced aggregate does not exist: the routes answer 404, not 400. */
export class NotFoundError extends DomainError {}

/**
 * The one read-or-404 rule. A store reads the row and hands the promise here
 * with its aggregate's message, so every store refuses a missing record the
 * same way and no caller repeats the null check.
 */
export async function orNotFound<T>(reading: Promise<T | null>, message: string): Promise<T> {
  const found = await reading;
  if (found === null) throw new NotFoundError(message);
  return found;
}
