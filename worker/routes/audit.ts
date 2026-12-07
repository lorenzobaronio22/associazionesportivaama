import { Hono } from "hono";
import { createDb } from "../db";
import { memberStore } from "../domain/members";
import type { AppContext } from "../types";
import { requireActor } from "./http";

export const auditRoutes = new Hono<AppContext>();

auditRoutes.get("/", async (c) => {
  await requireActor(c);
  const activity = await memberStore(createDb(c.env)).recentActivity(50);
  return c.json({ activity });
});
