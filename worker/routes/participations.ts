import { Hono } from "hono";
import { createDb } from "../db";
import type { ParticipationInput, VatDecisionInput } from "../domain/participation-rules";
import { participationStore } from "../domain/participations";
import type { AppContext } from "../types";
import { domainHandler, readBody, requireActor } from "./http";

/**
 * Participations hang off two aggregates — an edition's roster and a member's
 * history — so this router is mounted at `/api` and owns both paths.
 */
export const participationRoutes = new Hono<AppContext>();

participationRoutes.get("/editions/:editionId/participations", async (c) => {
  await requireActor(c);
  const participations = await participationStore(createDb(c.env)).listByEdition(
    c.req.param("editionId"),
  );
  return c.json({ participations });
});

participationRoutes.post(
  "/editions/:editionId/participations",
  domainHandler<"/editions/:editionId/participations">(async (c) => {
    const actor = await requireActor(c);
    const body = await readBody<ParticipationInput>(c.req.raw);
    const participation = await participationStore(createDb(c.env)).create(
      c.req.param("editionId"),
      body,
      actor,
    );
    return c.json({ participation }, 201);
  }),
);

participationRoutes.get("/members/:id/participations", async (c) => {
  await requireActor(c);
  const participations = await participationStore(createDb(c.env)).listByMember(
    c.req.param("id"),
  );
  return c.json({ participations });
});

participationRoutes.patch(
  "/participations/:id",
  domainHandler<"/participations/:id">(async (c) => {
    const actor = await requireActor(c);
    const body = await readBody<ParticipationInput>(c.req.raw);
    const participation = await participationStore(createDb(c.env)).update(
      c.req.param("id"),
      body,
      actor,
    );
    return c.json({ participation });
  }),
);

/** Without `vatRegime` the regime is recomputed; with it, the choice is frozen. */
participationRoutes.post(
  "/participations/:id/vat",
  domainHandler<"/participations/:id/vat">(async (c) => {
    const actor = await requireActor(c);
    const body = await readBody<VatDecisionInput>(c.req.raw);
    const participation = await participationStore(createDb(c.env)).decideVat(
      c.req.param("id"),
      body,
      actor,
    );
    return c.json({ participation });
  }),
);
