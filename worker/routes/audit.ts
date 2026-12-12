import { Hono } from "hono";
import { createDb } from "../db";
import { recentActivity } from "../domain/audit";
import type { AppContext } from "../types";
import { requireActor } from "./http";

export const auditRoutes = new Hono<AppContext>();

auditRoutes.get("/", async (c) => {
  await requireActor(c);
  const activity = await recentActivity(createDb(c.env), 50);
  return c.json({ activity });
});
