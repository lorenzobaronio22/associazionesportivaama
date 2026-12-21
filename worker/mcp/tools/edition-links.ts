import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { assertScope, json, type McpToolbox } from "../toolkit";

/** The web links attached to an edition: full CRUD, with soft delete and restore. */
export function registerEditionLinkTools(server: McpServer, toolbox: McpToolbox): void {
  const { identity, actor, links } = toolbox;

  server.registerTool(
    "edition_links_list",
    {
      title: "Elenca link edizione",
      description:
        "Elenca i link web di un'edizione (nome, descrizione, URL). I link archiviati sono esclusi " +
        "a meno che `includeArchived` sia true. Un'edizione può non avere link.",
      inputSchema: z.object({
        editionId: z.string().describe("Id dell'edizione"),
        includeArchived: z
          .boolean()
          .optional()
          .describe("Includi i link archiviati (predefinito false) per consultarli o ripristinarli."),
      }),
      annotations: { readOnlyHint: true },
    },
    async ({ editionId, includeArchived }) => {
      assertScope(identity, "members:read");
      const list = await links.listLinks(editionId, { includeDeleted: includeArchived });
      return json({ count: list.length, links: list });
    },
  );

  server.registerTool(
    "edition_link_create",
    {
      title: "Crea link edizione",
      description:
        "Aggiunge un link web a un'edizione. Il nome è obbligatorio e l'URL deve essere un indirizzo " +
        "http o https valido. Non c'è un limite al numero di link per edizione. " +
        'Esempio: editionId "…", name "Programma", description "Iscrizioni online", url "https://example.com/iscrizioni".',
      inputSchema: z.object({
        editionId: z.string().describe("Id dell'edizione"),
        name: z.string().describe("Nome del link, max 80 caratteri"),
        description: z
          .string()
          .nullable()
          .optional()
          .describe("Descrizione libera, max 500 caratteri."),
        url: z.string().describe("URL del link: indirizzo http o https valido."),
      }),
      annotations: { readOnlyHint: false, idempotentHint: false },
    },
    async ({ editionId, ...input }) => {
      assertScope(identity, "members:write");
      const link = await links.createLink(editionId, input, actor);
      return json({ created: true, link });
    },
  );

  server.registerTool(
    "edition_link_update",
    {
      title: "Aggiorna link edizione",
      description:
        "Aggiorna solo i campi indicati di un link (nome, descrizione, URL). Un link archiviato " +
        "è in sola lettura finché non viene ripristinato.",
      inputSchema: z.object({
        id: z.string().describe("Id del link"),
        name: z.string().optional().describe("Nuovo nome, max 80 caratteri"),
        description: z.string().nullable().optional().describe("Nuova descrizione (null la cancella)"),
        url: z.string().optional().describe("Nuovo URL http o https valido"),
      }),
      annotations: { readOnlyHint: false, idempotentHint: true },
    },
    async ({ id, ...changes }) => {
      assertScope(identity, "members:write");
      const link = await links.updateLink(id, changes, actor);
      return json({ updated: true, link });
    },
  );

  server.registerTool(
    "edition_link_delete",
    {
      title: "Elimina link edizione",
      description:
        "Archivia un link di un'edizione: si può ripristinare con edition_link_restore. " +
        "L'edizione stessa non viene toccata.",
      inputSchema: z.object({ id: z.string().describe("Id del link") }),
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true },
    },
    async ({ id }) => {
      assertScope(identity, "members:write");
      const link = await links.removeLink(id, actor);
      return json({ deleted: true, link });
    },
  );

  server.registerTool(
    "edition_link_restore",
    {
      title: "Ripristina link edizione",
      description: "Riporta tra i link attivi un link archiviato di un'edizione.",
      inputSchema: z.object({ id: z.string().describe("Id del link archiviato") }),
      annotations: { readOnlyHint: false, idempotentHint: true },
    },
    async ({ id }) => {
      assertScope(identity, "members:write");
      const link = await links.restoreLink(id, actor);
      return json({ restored: true, link });
    },
  );
}
