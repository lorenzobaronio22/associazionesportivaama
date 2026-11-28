import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { createDb } from "../db";
import { memberStore } from "../domain/members";
import type { AppContext } from "../types";

export const auditRoutes = new Hono<AppContext>();

auditRoutes.get("/", async (c) => {
  const session = await c.get("auth").api.getSession({ headers: c.req.raw.headers });
  if (!session) throw new HTTPException(401, { message: "Autenticazione richiesta." });

  const activity = await memberStore(createDb(c.env)).recentActivity(50);
  return c.json({ activity });
});
