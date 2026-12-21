import { Hono } from "hono";
import type { EditionInput, ServiceInput } from "../domain/catalog-rules";
import { catalogStore } from "../domain/catalog";
import { editionLinkStore, type EditionLinkInput } from "../domain/edition-links";
import type { AppContext } from "../types";
import { queryFlag, readBody, requireActor } from "./http";

export const catalogRoutes = new Hono<AppContext>();

/** Active services only, unless the UI asks for the archived ones to restore them. */
catalogRoutes.get("/services", async (c) => {
  await requireActor(c);
  const services = await catalogStore(c.var.db).listServices({
    includeDeleted: queryFlag(c, "includeDeleted"),
  });
  return c.json({ services });
});

catalogRoutes.post("/services", async (c) => {
  const actor = await requireActor(c);
  const body = await readBody<ServiceInput>(c.req.raw);
  const service = await catalogStore(c.var.db).createService(body, actor);
  return c.json({ service }, 201);
});

catalogRoutes.patch("/services/:id", async (c) => {
  const actor = await requireActor(c);
  const body = await readBody<ServiceInput>(c.req.raw);
  const service = await catalogStore(c.var.db).updateService(c.req.param("id"), body, actor);
  return c.json({ service });
});

/** Archives the service (soft delete); its archived editions stay readable. */
catalogRoutes.delete("/services/:id", async (c) => {
  const actor = await requireActor(c);
  const service = await catalogStore(c.var.db).removeService(c.req.param("id"), actor);
  return c.json({ service });
});

catalogRoutes.post("/services/:id/restore", async (c) => {
  const actor = await requireActor(c);
  const service = await catalogStore(c.var.db).restoreService(c.req.param("id"), actor);
  return c.json({ service });
});

catalogRoutes.get("/editions", async (c) => {
  await requireActor(c);
  const editions = await catalogStore(c.var.db).listEditions({
    serviceId: c.req.query("serviceId"),
    upcoming: queryFlag(c, "upcoming"),
    includeDeleted: queryFlag(c, "includeDeleted"),
  });
  return c.json({ editions });
});

catalogRoutes.post("/editions", async (c) => {
  const actor = await requireActor(c);
  const body = await readBody<EditionInput>(c.req.raw);
  const edition = await catalogStore(c.var.db).createEdition(body, actor);
  return c.json({ edition }, 201);
});

catalogRoutes.patch("/editions/:id", async (c) => {
  const actor = await requireActor(c);
  const body = await readBody<EditionInput>(c.req.raw);
  const edition = await catalogStore(c.var.db).updateEdition(c.req.param("id"), body, actor);
  return c.json({ edition });
});

/**
 * Archives the edition. `?cascade=1` is the second confirmation: it cancels the
 * active registrations before archiving, so the roster keeps their history.
 */
catalogRoutes.delete("/editions/:id", async (c) => {
  const actor = await requireActor(c);
  const cascade = queryFlag(c, "cascade");
  const edition = await catalogStore(c.var.db).removeEdition(c.req.param("id"), actor, {
    cancelParticipations: cascade,
  });
  return c.json({ edition });
});

catalogRoutes.post("/editions/:id/restore", async (c) => {
  const actor = await requireActor(c);
  const edition = await catalogStore(c.var.db).restoreEdition(c.req.param("id"), actor);
  return c.json({ edition });
});

catalogRoutes.get("/editions/:editionId/links", async (c) => {
  await requireActor(c);
  const links = await editionLinkStore(c.var.db).listLinks(c.req.param("editionId"), {
    includeDeleted: queryFlag(c, "includeDeleted"),
  });
  return c.json({ links });
});

catalogRoutes.post("/editions/:editionId/links", async (c) => {
  const actor = await requireActor(c);
  const body = await readBody<EditionLinkInput>(c.req.raw);
  const link = await editionLinkStore(c.var.db).createLink(
    c.req.param("editionId"),
    body,
    actor,
  );
  return c.json({ link }, 201);
});

catalogRoutes.patch("/links/:id", async (c) => {
  const actor = await requireActor(c);
  const body = await readBody<EditionLinkInput>(c.req.raw);
  const link = await editionLinkStore(c.var.db).updateLink(c.req.param("id"), body, actor);
  return c.json({ link });
});

/** Soft delete: the link is archived and can be restored. */
catalogRoutes.delete("/links/:id", async (c) => {
  const actor = await requireActor(c);
  const link = await editionLinkStore(c.var.db).removeLink(c.req.param("id"), actor);
  return c.json({ link });
});

catalogRoutes.post("/links/:id/restore", async (c) => {
  const actor = await requireActor(c);
  const link = await editionLinkStore(c.var.db).restoreLink(c.req.param("id"), actor);
  return c.json({ link });
});
