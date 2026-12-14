import type { Context } from "hono";
import { HTTPException } from "hono/http-exception";
import type { Actor } from "../domain/audit";
import { DomainError, NotFoundError } from "../domain/errors";
import type { AppContext } from "../types";

/** Resolves the signed-in user or fails the request with 401. */
export async function requireActor(c: Context<AppContext>): Promise<Actor> {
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

/** The API's boolean flags: `?flag=1` and `?flag=true` both mean yes. */
export function queryFlag(c: Context<AppContext>, name: string): boolean {
  return ["1", "true"].includes(c.req.query(name) ?? "");
}

/**
 * The HTTP status a deliberate domain failure maps to. A missing aggregate is
 * 404, every other rule violation is 400. Used by `onError` in the Worker entry
 * point, which is the only place a route's error becomes a response.
 */
export function domainStatus(error: DomainError): 404 | 400 {
  return error instanceof NotFoundError ? 404 : 400;
}
