import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { ISSUERS, SERVICE_CATEGORIES } from "../../domain/catalog-fields";
import { DATE_HINT, assertScope, json, type McpToolbox } from "../toolkit";

/** The catalogue: services and their dated editions. */
export function registerCatalogTools(server: McpServer, toolbox: McpToolbox): void {
  const { identity, actor, catalog } = toolbox;

  server.registerTool(
    "services_list",
    {
      title: "Elenca servizi",
      description:
        "Restituisce il catalogo dei servizi (Evento, Retreat, Formazione, Team building) con descrizione. " +
        "I servizi archiviati sono esclusi a meno che `includeArchived` sia true. " +
        "Per le date e i luoghi usa editions_list.",
      inputSchema: z.object({
        includeArchived: z
          .boolean()
          .optional()
          .describe("Includi i servizi archiviati (predefinito false) per consultarli o ripristinarli."),
      }),
      annotations: { readOnlyHint: true },
    },
    async ({ includeArchived }) => {
      assertScope(identity, "members:read");
      const services = await catalog.listServices({ includeDeleted: includeArchived });
      return json({ count: services.length, services });
    },
  );

  server.registerTool(
    "service_create",
    {
      title: "Crea servizio",
      description:
        "Aggiunge una voce al catalogo. Non ha prezzo né date: quelli stanno sull'edizione. " +
        'Esempio: name "Retreat sul Lago Maggiore", category "retreat".',
      inputSchema: z.object({
        name: z.string().describe("Nome del servizio, per esempio \"Retreat sul Lago Maggiore\""),
        category: z.enum(SERVICE_CATEGORIES).describe("Categoria: event, retreat, training, team_building."),
        description: z.string().nullable().optional().describe("Descrizione libera, massimo 500 caratteri."),
      }),
      annotations: { readOnlyHint: false, idempotentHint: false },
    },
    async (input) => {
      assertScope(identity, "members:write");
      const service = await catalog.createService(input, actor);
      return json({ created: true, service });
    },
  );

  server.registerTool(
    "service_update",
    {
      title: "Aggiorna servizio",
      description: "Aggiorna solo i campi indicati di una voce di catalogo.",
      inputSchema: z.object({
        id: z.string().describe("Id del servizio"),
        name: z.string().optional().describe("Nuovo nome"),
        category: z.enum(SERVICE_CATEGORIES).optional().describe("Nuova categoria"),
        description: z.string().nullable().optional().describe("Nuova descrizione (null la cancella)."),
      }),
      annotations: { readOnlyHint: false, idempotentHint: true },
    },
    async ({ id, ...changes }) => {
      assertScope(identity, "members:write");
      const service = await catalog.updateService(id, changes, actor);
      return json({ updated: true, service });
    },
  );

  server.registerTool(
    "service_delete",
    {
      title: "Elimina servizio",
      description:
        "Archivia una voce di catalogo: si può ripristinare con service_restore. Le edizioni archiviate non " +
        "la trattengono; se ha edizioni non archiviate l'operazione è rifiutata, perché vanno archiviate prima.",
      inputSchema: z.object({ id: z.string().describe("Id del servizio") }),
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true },
    },
    async ({ id }) => {
      assertScope(identity, "members:write");
      const service = await catalog.removeService(id, actor);
      return json({ deleted: true, service });
    },
  );

  server.registerTool(
    "service_restore",
    {
      title: "Ripristina servizio",
      description:
        "Riporta in catalogo un servizio archiviato. Le sue edizioni restano archiviate: usa edition_restore per " +
        "quelle.",
      inputSchema: z.object({ id: z.string().describe("Id del servizio archiviato") }),
      annotations: { readOnlyHint: false, idempotentHint: true },
    },
    async ({ id }) => {
      assertScope(identity, "members:write");
      const service = await catalog.restoreService(id, actor);
      return json({ restored: true, service });
    },
  );

  server.registerTool(
    "editions_list",
    {
      title: "Elenca edizioni",
      description:
        "Elenca le edizioni datate, con titolo facoltativo, servizio, luogo, ente di inquadramento e prezzo proposto. " +
        "`upcoming` limita alle edizioni non ancora iniziate; le edizioni archiviate sono escluse " +
        "a meno che `includeArchived` sia true. I link di un'edizione si leggono con edition_links_list.",
      inputSchema: z.object({
        serviceId: z.string().optional().describe("Filtra per servizio"),
        upcoming: z.boolean().optional().describe("Solo edizioni da oggi in avanti (predefinito false)"),
        includeArchived: z
          .boolean()
          .optional()
          .describe("Includi le edizioni archiviate (predefinito false) per consultare lo storico o ripristinarle."),
      }),
      annotations: { readOnlyHint: true },
    },
    async ({ serviceId, upcoming, includeArchived }) => {
      assertScope(identity, "members:read");
      const editions = await catalog.listEditions({ serviceId, upcoming, includeDeleted: includeArchived });
      return json({ count: editions.length, editions });
    },
  );

  server.registerTool(
    "edition_create",
    {
      title: "Crea edizione",
      description:
        "Programma un servizio in una data e un luogo. La data di inizio è anche la data usata per il regime IVA " +
        "delle iscrizioni. Il prezzo è una proposta: l'importo effettivo si mette sull'iscrizione. " +
        'Esempio: serviceId "…", startsOn "14/03/2027", location "Lago di Monate", issuer "csen", priceCents 4500.',
      inputSchema: z.object({
        serviceId: z.string().describe("Id del servizio a catalogo"),
        title: z
          .string()
          .nullable()
          .optional()
          .describe("Titolo facoltativo dell'edizione, max 80 caratteri."),
        startsOn: z.string().describe(`Primo giorno dell'edizione. ${DATE_HINT}`),
        endsOn: z.string().nullable().optional().describe(`Ultimo giorno, se dura più di un giorno. ${DATE_HINT}`),
        location: z.string().nullable().optional().describe("Luogo dell'edizione (max 80 caratteri)."),
        issuer: z.enum(ISSUERS).nullable().optional().describe("Ente di inquadramento: ama, csen, csi, other."),
        priceCents: z
          .number()
          .int()
          .min(0)
          .nullable()
          .optional()
          .describe("Prezzo proposto in centesimi (4500 = 45,00 €)."),
        notes: z.string().nullable().optional().describe("Note, massimo 500 caratteri."),
      }),
      annotations: { readOnlyHint: false, idempotentHint: false },
    },
    async (input) => {
      assertScope(identity, "members:write");
      const edition = await catalog.createEdition(input, actor);
      return json({ created: true, edition });
    },
  );

  server.registerTool(
    "edition_update",
    {
      title: "Aggiorna edizione",
      description:
        "Aggiorna solo i campi indicati di un'edizione. Il servizio si può cambiare solo finché non ci sono iscrizioni.",
      inputSchema: z.object({
        id: z.string().describe("Id dell'edizione"),
        serviceId: z.string().optional().describe("Nuovo servizio (solo senza iscrizioni)"),
        title: z
          .string()
          .nullable()
          .optional()
          .describe("Nuovo titolo facoltativo (null lo cancella)"),
        startsOn: z.string().optional().describe(`Nuovo primo giorno. ${DATE_HINT}`),
        endsOn: z.string().nullable().optional().describe(`Nuovo ultimo giorno. ${DATE_HINT}`),
        location: z.string().nullable().optional().describe("Nuovo luogo (null lo cancella)"),
        issuer: z.enum(ISSUERS).nullable().optional().describe("Nuovo ente di inquadramento (null lo cancella)"),
        priceCents: z.number().int().min(0).nullable().optional().describe("Nuovo prezzo proposto in centesimi"),
        notes: z.string().nullable().optional().describe("Nuove note (null le cancella)"),
      }),
      annotations: { readOnlyHint: false, idempotentHint: true },
    },
    async ({ id, ...changes }) => {
      assertScope(identity, "members:write");
      const edition = await catalog.updateEdition(id, changes, actor);
      return json({ updated: true, edition });
    },
  );

  server.registerTool(
    "edition_delete",
    {
      title: "Elimina edizione",
      description:
        "Archivia un'edizione: si può ripristinare con edition_restore. Senza iscrizioni attive basta la chiamata; " +
        "con almeno una serve `cascade: true`, che la annulla (reversibile) prima di archiviare l'edizione. " +
        "Chiedi conferma all'utente prima di usare cascade.",
      inputSchema: z.object({
        id: z.string().describe("Id dell'edizione"),
        cascade: z
          .boolean()
          .optional()
          .describe("Annulla anche le iscrizioni attive, dopo la conferma dell'utente (predefinito false)"),
      }),
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true },
    },
    async ({ id, cascade }) => {
      assertScope(identity, "members:write");
      const edition = await catalog.removeEdition(id, actor, { cancelParticipations: cascade === true });
      return json({ deleted: true, edition });
    },
  );

  server.registerTool(
    "edition_restore",
    {
      title: "Ripristina edizione",
      description: "Riporta in catalogo un'edizione archiviata, con le sue iscrizioni annullate.",
      inputSchema: z.object({ id: z.string().describe("Id dell'edizione archiviata") }),
      annotations: { readOnlyHint: false, idempotentHint: true },
    },
    async ({ id }) => {
      assertScope(identity, "members:write");
      const edition = await catalog.restoreEdition(id, actor);
      return json({ restored: true, edition });
    },
  );
}
