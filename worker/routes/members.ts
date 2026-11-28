import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import { createDb } from "../db";
import { MemberError, memberStore, type Actor } from "../domain/members";
import type { AppContext } from "../types";

export const membersRoutes = new Hono<AppContext>();

const nameSchema = z.object({ name: z.string().min(1).max(80) });

/** Resolves the signed-in user or fails the request with 401. */
async function requireActor(c: { get: (key: "auth") => AppContext["Variables"]["auth"]; req: { raw: Request } }): Promise<Actor> {
  const session = await c.get("auth").api.getSession({ headers: c.req.raw.headers });
  if (!session) {
    throw new HTTPException(401, { message: "Autenticazione richiesta." });
  }
  return { id: session.user.id, label: session.user.email, source: "web" };
}

membersRoutes.get("/", async (c) => {
  await requireActor(c);
  const query = c.req.query("query");
  const members = await memberStore(createDb(c.env)).list(query);
  return c.json({ members });
});

membersRoutes.post("/", async (c) => {
  const actor = await requireActor(c);
  const parsed = nameSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) {
    throw new HTTPException(400, { message: "Il nome è obbligatorio (max 80 caratteri)." });
  }

  try {
    const member = await memberStore(createDb(c.env)).create(parsed.data.name, actor);
    return c.json({ member }, 201);
  } catch (error) {
    if (error instanceof MemberError) throw new HTTPException(400, { message: error.message });
    throw error;
  }
});

membersRoutes.patch("/:id", async (c) => {
  const actor = await requireActor(c);
  const parsed = nameSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) {
    throw new HTTPException(400, { message: "Il nome è obbligatorio (max 80 caratteri)." });
  }

  try {
    const member = await memberStore(createDb(c.env)).rename(c.req.param("id"), parsed.data.name, actor);
    return c.json({ member });
  } catch (error) {
    if (error instanceof MemberError) {
      throw new HTTPException(error.message === "Associato non trovato." ? 404 : 400, { message: error.message });
    }
    throw error;
  }
});

membersRoutes.delete("/:id", async (c) => {
  const actor = await requireActor(c);
  try {
    const member = await memberStore(createDb(c.env)).remove(c.req.param("id"), actor);
    return c.json({ member });
  } catch (error) {
    if (error instanceof MemberError) throw new HTTPException(404, { message: error.message });
    throw error;
  }
});
