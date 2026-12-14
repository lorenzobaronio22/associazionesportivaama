import { Hono } from "hono";
import { normalizeCardType } from "../domain/member-rules";
import type { NumeratorInput } from "../domain/numerator-rules";
import { numeratorStore } from "../domain/numerators";
import type { AppContext } from "../types";
import { domainHandler, queryFlag, readBody, requireActor } from "./http";

export const numeratorRoutes = new Hono<AppContext>();

/** Active numerators only, unless the UI asks for the archived ones to recover them. */
numeratorRoutes.get("/", async (c) => {
  await requireActor(c);
  const numerators = await numeratorStore(c.var.db).list({
    includeDeleted: queryFlag(c, "includeDeleted"),
  });
  return c.json({ numerators });
});

/**
 * The next number for a card type. Read-only: looking at the number never
 * advances it, only creating the card does.
 */
numeratorRoutes.get(
  "/next",
  domainHandler<"/next">(async (c) => {
    await requireActor(c);
    const type = normalizeCardType(c.req.query("type"));
    return c.json(await numeratorStore(c.var.db).nextNumber(type));
  }),
);

numeratorRoutes.post(
  "/",
  domainHandler<"/">(async (c) => {
    const actor = await requireActor(c);
    const body = await readBody<NumeratorInput>(c.req.raw);
    const numerator = await numeratorStore(c.var.db).create(body, actor);
    return c.json({ numerator }, 201);
  }),
);

numeratorRoutes.patch(
  "/:id",
  domainHandler<"/:id">(async (c) => {
    const actor = await requireActor(c);
    const body = await readBody<NumeratorInput>(c.req.raw);
    const numerator = await numeratorStore(c.var.db).update(c.req.param("id"), body, actor);
    return c.json({ numerator });
  }),
);

/** Archives the numerator (soft delete): the card type is then free for a new one. */
numeratorRoutes.delete(
  "/:id",
  domainHandler<"/:id">(async (c) => {
    const actor = await requireActor(c);
    const numerator = await numeratorStore(c.var.db).remove(c.req.param("id"), actor);
    return c.json({ numerator });
  }),
);

numeratorRoutes.post(
  "/:id/restore",
  domainHandler<"/:id/restore">(async (c) => {
    const actor = await requireActor(c);
    const numerator = await numeratorStore(c.var.db).restore(c.req.param("id"), actor);
    return c.json({ numerator });
  }),
);
