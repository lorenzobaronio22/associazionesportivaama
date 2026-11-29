import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { createDb } from "../db";
import {
  CARD_NOT_FOUND,
  MEMBER_NOT_FOUND,
  MemberError,
  memberStore,
  type Actor,
  type CardInput,
  type MemberInput,
} from "../domain/members";
import type { AppContext } from "../types";

export const membersRoutes = new Hono<AppContext>();

/** Resolves the signed-in user or fails the request with 401. */
async function requireActor(c: { get: (key: "auth") => AppContext["Variables"]["auth"]; req: { raw: Request } }): Promise<Actor> {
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
async function readBody<T extends object>(request: Request): Promise<T> {
  const body: unknown = await request.json().catch(() => null);
  return body && typeof body === "object" && !Array.isArray(body) ? (body as T) : ({} as T);
}

function toHttpError(error: unknown): never {
  if (error instanceof MemberError) {
    const notFound = error.message === MEMBER_NOT_FOUND || error.message === CARD_NOT_FOUND;
    const status = notFound ? 404 : 400;
    // JSON body: the SPA shows `message` verbatim, so validation errors such as
    // "la scadenza precede il rilascio" reach the person who typed them.
    throw new HTTPException(status, {
      message: error.message,
      res: Response.json({ message: error.message }, { status }),
    });
  }
  throw error;
}

membersRoutes.get("/", async (c) => {
  await requireActor(c);
  const includeFormer = ["1", "true"].includes(c.req.query("includeFormer") ?? "");
  const members = await memberStore(createDb(c.env)).list(c.req.query("query"), { includeFormer });
  return c.json({ members });
});

membersRoutes.post("/", async (c) => {
  const actor = await requireActor(c);
  const body = await readBody<MemberInput>(c.req.raw);

  try {
    const member = await memberStore(createDb(c.env)).create(body, actor);
    return c.json({ member }, 201);
  } catch (error) {
    toHttpError(error);
  }
});

membersRoutes.patch("/:id", async (c) => {
  const actor = await requireActor(c);
  const body = await readBody<MemberInput>(c.req.raw);

  try {
    const member = await memberStore(createDb(c.env)).update(c.req.param("id"), body, actor);
    return c.json({ member });
  } catch (error) {
    toHttpError(error);
  }
});

/** Archives the member (soft delete); nothing is removed. */
membersRoutes.delete("/:id", async (c) => {
  const actor = await requireActor(c);
  try {
    const member = await memberStore(createDb(c.env)).remove(c.req.param("id"), actor);
    return c.json({ member });
  } catch (error) {
    toHttpError(error);
  }
});

membersRoutes.post("/:id/restore", async (c) => {
  const actor = await requireActor(c);
  try {
    const member = await memberStore(createDb(c.env)).restore(c.req.param("id"), actor);
    return c.json({ member });
  } catch (error) {
    toHttpError(error);
  }
});

membersRoutes.post("/:id/cards", async (c) => {
  const actor = await requireActor(c);
  const body = await readBody<CardInput>(c.req.raw);

  try {
    const member = await memberStore(createDb(c.env)).addCard(c.req.param("id"), body, actor);
    return c.json({ member }, 201);
  } catch (error) {
    toHttpError(error);
  }
});

membersRoutes.patch("/:id/cards/:cardId", async (c) => {
  const actor = await requireActor(c);
  const body = await readBody<CardInput>(c.req.raw);

  try {
    const member = await memberStore(createDb(c.env)).updateCard(
      c.req.param("id"),
      c.req.param("cardId"),
      body,
      actor,
    );
    return c.json({ member });
  } catch (error) {
    toHttpError(error);
  }
});

membersRoutes.delete("/:id/cards/:cardId", async (c) => {
  const actor = await requireActor(c);
  try {
    const member = await memberStore(createDb(c.env)).removeCard(
      c.req.param("id"),
      c.req.param("cardId"),
      actor,
    );
    return c.json({ member });
  } catch (error) {
    toHttpError(error);
  }
});
