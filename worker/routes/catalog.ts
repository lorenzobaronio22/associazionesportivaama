import { Hono } from "hono";
import type { EditionInput, ServiceInput } from "../domain/catalog-rules";
import { catalogStore } from "../domain/catalog";
import type { AppContext } from "../types";
import { domainHandler, queryFlag, readBody, requireActor } from "./http";

export const catalogRoutes = new Hono<AppContext>();

/** Active services only, unless the UI asks for the archived ones to restore them. */
catalogRoutes.get("/services", async (c) => {
  await requireActor(c);
  const services = await catalogStore(c.var.db).listServices({
    includeDeleted: queryFlag(c, "includeDeleted"),
  });
  return c.json({ services });
});

catalogRoutes.post(
  "/services",
  domainHandler<"/services">(async (c) => {
    const actor = await requireActor(c);
    const body = await readBody<ServiceInput>(c.req.raw);
    const service = await catalogStore(c.var.db).createService(body, actor);
    return c.json({ service }, 201);
  }),
);

catalogRoutes.patch(
  "/services/:id",
  domainHandler<"/services/:id">(async (c) => {
    const actor = await requireActor(c);
    const body = await readBody<ServiceInput>(c.req.raw);
    const service = await catalogStore(c.var.db).updateService(c.req.param("id"), body, actor);
    return c.json({ service });
  }),
);

/** Archives the service (soft delete); its archived editions stay readable. */
catalogRoutes.delete(
  "/services/:id",
  domainHandler<"/services/:id">(async (c) => {
    const actor = await requireActor(c);
    const service = await catalogStore(c.var.db).removeService(c.req.param("id"), actor);
    return c.json({ service });
  }),
);

catalogRoutes.post(
  "/services/:id/restore",
  domainHandler<"/services/:id/restore">(async (c) => {
    const actor = await requireActor(c);
    const service = await catalogStore(c.var.db).restoreService(c.req.param("id"), actor);
    return c.json({ service });
  }),
);

catalogRoutes.get("/editions", async (c) => {
  await requireActor(c);
  const editions = await catalogStore(c.var.db).listEditions({
    serviceId: c.req.query("serviceId"),
    upcoming: queryFlag(c, "upcoming"),
    includeDeleted: queryFlag(c, "includeDeleted"),
  });
  return c.json({ editions });
});

catalogRoutes.post(
  "/editions",
  domainHandler<"/editions">(async (c) => {
    const actor = await requireActor(c);
    const body = await readBody<EditionInput>(c.req.raw);
    const edition = await catalogStore(c.var.db).createEdition(body, actor);
    return c.json({ edition }, 201);
  }),
);

catalogRoutes.patch(
  "/editions/:id",
  domainHandler<"/editions/:id">(async (c) => {
    const actor = await requireActor(c);
    const body = await readBody<EditionInput>(c.req.raw);
    const edition = await catalogStore(c.var.db).updateEdition(c.req.param("id"), body, actor);
    return c.json({ edition });
  }),
);

/**
 * Archives the edition. `?cascade=1` is the second confirmation: it cancels the
 * active registrations before archiving, so the roster keeps their history.
 */
catalogRoutes.delete(
  "/editions/:id",
  domainHandler<"/editions/:id">(async (c) => {
    const actor = await requireActor(c);
    const cascade = queryFlag(c, "cascade");
    const edition = await catalogStore(c.var.db).removeEdition(c.req.param("id"), actor, {
      cancelParticipations: cascade,
    });
    return c.json({ edition });
  }),
);

catalogRoutes.post(
  "/editions/:id/restore",
  domainHandler<"/editions/:id/restore">(async (c) => {
    const actor = await requireActor(c);
    const edition = await catalogStore(c.var.db).restoreEdition(c.req.param("id"), actor);
    return c.json({ edition });
  }),
);
