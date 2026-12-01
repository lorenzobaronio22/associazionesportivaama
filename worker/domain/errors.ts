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
