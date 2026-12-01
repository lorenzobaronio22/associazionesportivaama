import { Hono } from "hono";
import { createDb } from "../db";
import type { EditionInput, ServiceInput } from "../domain/catalog-rules";
import { catalogStore } from "../domain/catalog";
import type { AppContext } from "../types";
import { readBody, requireActor, toHttpError } from "./http";

export const catalogRoutes = new Hono<AppContext>();

catalogRoutes.get("/services", async (c) => {
  await requireActor(c);
  const services = await catalogStore(createDb(c.env)).listServices();
  return c.json({ services });
});

catalogRoutes.post("/services", async (c) => {
  const actor = await requireActor(c);
  const body = await readBody<ServiceInput>(c.req.raw);
  try {
    const service = await catalogStore(createDb(c.env)).createService(body, actor);
    return c.json({ service }, 201);
  } catch (error) {
    toHttpError(error);
  }
});

catalogRoutes.patch("/services/:id", async (c) => {
  const actor = await requireActor(c);
  const body = await readBody<ServiceInput>(c.req.raw);
  try {
    const service = await catalogStore(createDb(c.env)).updateService(c.req.param("id"), body, actor);
    return c.json({ service });
  } catch (error) {
    toHttpError(error);
  }
});

catalogRoutes.delete("/services/:id", async (c) => {
  const actor = await requireActor(c);
  try {
    const service = await catalogStore(createDb(c.env)).removeService(c.req.param("id"), actor);
    return c.json({ service });
  } catch (error) {
    toHttpError(error);
  }
});

catalogRoutes.get("/editions", async (c) => {
  await requireActor(c);
  const upcoming = ["1", "true"].includes(c.req.query("upcoming") ?? "");
  const editions = await catalogStore(createDb(c.env)).listEditions({
    serviceId: c.req.query("serviceId"),
    upcoming,
  });
  return c.json({ editions });
});

catalogRoutes.post("/editions", async (c) => {
  const actor = await requireActor(c);
  const body = await readBody<EditionInput>(c.req.raw);
  try {
    const edition = await catalogStore(createDb(c.env)).createEdition(body, actor);
    return c.json({ edition }, 201);
  } catch (error) {
    toHttpError(error);
  }
});

catalogRoutes.patch("/editions/:id", async (c) => {
  const actor = await requireActor(c);
  const body = await readBody<EditionInput>(c.req.raw);
  try {
    const edition = await catalogStore(createDb(c.env)).updateEdition(c.req.param("id"), body, actor);
    return c.json({ edition });
  } catch (error) {
    toHttpError(error);
  }
});

catalogRoutes.delete("/editions/:id", async (c) => {
  const actor = await requireActor(c);
  try {
    const edition = await catalogStore(createDb(c.env)).removeEdition(c.req.param("id"), actor);
    return c.json({ edition });
  } catch (error) {
    toHttpError(error);
  }
});
