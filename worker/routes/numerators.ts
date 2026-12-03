import { Hono } from "hono";
import { createDb } from "../db";
import type { NumeratorInput } from "../domain/numerator-rules";
import { normalizeNumeratorType } from "../domain/numerator-rules";
import { numeratorStore } from "../domain/numerators";
import type { AppContext } from "../types";
import { readBody, requireActor, toHttpError } from "./http";

export const numeratorRoutes = new Hono<AppContext>();

/** Active numerators only, unless the UI asks for the archived ones to recover them. */
numeratorRoutes.get("/", async (c) => {
  await requireActor(c);
  const includeDeleted = ["1", "true"].includes(c.req.query("includeDeleted") ?? "");
  const numerators = await numeratorStore(createDb(c.env)).list({ includeDeleted });
  return c.json({ numerators });
});

/**
 * The next number for a card type. Read-only: looking at the number never
 * advances it, only creating the card does.
 */
numeratorRoutes.get("/next", async (c) => {
  await requireActor(c);
  try {
    const type = normalizeNumeratorType(c.req.query("type"));
    return c.json(await numeratorStore(createDb(c.env)).nextNumber(type));
  } catch (error) {
    toHttpError(error);
  }
});

numeratorRoutes.post("/", async (c) => {
  const actor = await requireActor(c);
  const body = await readBody<NumeratorInput>(c.req.raw);

  try {
    const numerator = await numeratorStore(createDb(c.env)).create(body, actor);
    return c.json({ numerator }, 201);
  } catch (error) {
    toHttpError(error);
  }
});

numeratorRoutes.patch("/:id", async (c) => {
  const actor = await requireActor(c);
  const body = await readBody<NumeratorInput>(c.req.raw);

  try {
    const numerator = await numeratorStore(createDb(c.env)).update(c.req.param("id"), body, actor);
    return c.json({ numerator });
  } catch (error) {
    toHttpError(error);
  }
});

/** Archives the numerator (soft delete): the card type is then free for a new one. */
numeratorRoutes.delete("/:id", async (c) => {
  const actor = await requireActor(c);
  try {
    const numerator = await numeratorStore(createDb(c.env)).remove(c.req.param("id"), actor);
    return c.json({ numerator });
  } catch (error) {
    toHttpError(error);
  }
});

numeratorRoutes.post("/:id/restore", async (c) => {
  const actor = await requireActor(c);
  try {
    const numerator = await numeratorStore(createDb(c.env)).restore(c.req.param("id"), actor);
    return c.json({ numerator });
  } catch (error) {
    toHttpError(error);
  }
});
