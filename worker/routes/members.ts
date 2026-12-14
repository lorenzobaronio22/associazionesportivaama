import { Hono } from "hono";
import { memberStore, type CardInput, type MemberInput } from "../domain/members";
import type { AppContext } from "../types";
import { domainHandler, queryFlag, readBody, requireActor } from "./http";

export const membersRoutes = new Hono<AppContext>();

membersRoutes.get("/", async (c) => {
  await requireActor(c);
  const members = await memberStore(c.var.db).list(c.req.query("query"), {
    includeFormer: queryFlag(c, "includeFormer"),
  });
  return c.json({ members });
});

membersRoutes.post(
  "/",
  domainHandler<"/">(async (c) => {
    const actor = await requireActor(c);
    const body = await readBody<MemberInput>(c.req.raw);
    const member = await memberStore(c.var.db).create(body, actor);
    return c.json({ member }, 201);
  }),
);

membersRoutes.patch(
  "/:id",
  domainHandler<"/:id">(async (c) => {
    const actor = await requireActor(c);
    const body = await readBody<MemberInput>(c.req.raw);
    const member = await memberStore(c.var.db).update(c.req.param("id"), body, actor);
    return c.json({ member });
  }),
);

/** Archives the member (soft delete); nothing is removed. */
membersRoutes.delete(
  "/:id",
  domainHandler<"/:id">(async (c) => {
    const actor = await requireActor(c);
    const member = await memberStore(c.var.db).remove(c.req.param("id"), actor);
    return c.json({ member });
  }),
);

membersRoutes.post(
  "/:id/restore",
  domainHandler<"/:id/restore">(async (c) => {
    const actor = await requireActor(c);
    const member = await memberStore(c.var.db).restore(c.req.param("id"), actor);
    return c.json({ member });
  }),
);

membersRoutes.post(
  "/:id/cards",
  domainHandler<"/:id/cards">(async (c) => {
    const actor = await requireActor(c);
    const body = await readBody<CardInput>(c.req.raw);
    const member = await memberStore(c.var.db).addCard(c.req.param("id"), body, actor);
    return c.json({ member }, 201);
  }),
);

membersRoutes.patch(
  "/:id/cards/:cardId",
  domainHandler<"/:id/cards/:cardId">(async (c) => {
    const actor = await requireActor(c);
    const body = await readBody<CardInput>(c.req.raw);
    const member = await memberStore(c.var.db).updateCard(
      c.req.param("id"),
      c.req.param("cardId"),
      body,
      actor,
    );
    return c.json({ member });
  }),
);

membersRoutes.delete(
  "/:id/cards/:cardId",
  domainHandler<"/:id/cards/:cardId">(async (c) => {
    const actor = await requireActor(c);
    const member = await memberStore(c.var.db).removeCard(
      c.req.param("id"),
      c.req.param("cardId"),
      actor,
    );
    return c.json({ member });
  }),
);
