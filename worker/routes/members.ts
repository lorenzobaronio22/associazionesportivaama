import { Hono } from "hono";
import { createDb } from "../db";
import { memberStore, type CardInput, type MemberInput } from "../domain/members";
import type { AppContext } from "../types";
import { readBody, requireActor, toHttpError } from "./http";

export const membersRoutes = new Hono<AppContext>();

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
