import { HTTPException } from "hono/http-exception";
import type { Actor } from "../domain/audit";
import { DomainError, NotFoundError } from "../domain/errors";
import type { AppContext } from "../types";

/** Resolves the signed-in user or fails the request with 401. */
export async function requireActor(c: {
  get: (key: "auth") => AppContext["Variables"]["auth"];
  req: { raw: Request };
}): Promise<Actor> {
  const session = await c.get("auth").api.getSession({ headers: c.req.raw.headers });
  if (!session) {
    throw new HTTPException(401, { message: "Autenticazione richiesta." });
  }
  return { id: session.user.id, label: session.user.email, source: "web" };
}

/**
 * The domain validates every field and returns Italian messages, so the routes
 * only need to guarantee that the body is an object.
 */
export async function readBody<T extends object>(request: Request): Promise<T> {
  const body: unknown = await request.json().catch(() => null);
  return body && typeof body === "object" && !Array.isArray(body) ? (body as T) : ({} as T);
}

/**
 * Maps a deliberate domain failure to its HTTP status. A missing aggregate is
 * 404, every other rule violation is 400, and the message — the contract the
 * SPA and the assistant show — is passed through untouched.
 */
export function toHttpError(error: unknown): never {
  if (error instanceof DomainError) {
    const status = error instanceof NotFoundError ? 404 : 400;
    throw new HTTPException(status, {
      message: error.message,
      res: Response.json({ message: error.message }, { status }),
    });
  }
  throw error;
}
