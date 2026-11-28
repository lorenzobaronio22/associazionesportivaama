import { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { createDb } from "../db";
import { memberStore, type Actor } from "../domain/members";
import type { Env } from "../env";
import type { McpScope } from "../auth";

export interface McpIdentity {
  userId: string | null;
  userLabel: string;
  clientId: string;
  scopes: Set<string>;
}

class InsufficientScopeError extends Error {
  constructor(scope: McpScope) {
    super(
      `Permesso mancante: l'assistente deve essere autorizzato con lo scope "${scope}". ` +
        `Ricollega l'assistente e accetta i permessi richiesti.`,
    );
    this.name = "InsufficientScopeError";
  }
}

function assertScope(identity: McpIdentity, scope: McpScope): void {
  if (!identity.scopes.has(scope)) throw new InsufficientScopeError(scope);
}

function json(payload: unknown) {
  return { content: [{ type: "text" as const, text: JSON.stringify(payload, null, 2) }] };
}

/**
 * Builds one MCP server for one authenticated request. Tools are thin wrappers
 * over `memberStore`, the same write path the web UI uses.
 */
export function buildServer(env: Env, identity: McpIdentity): McpServer {
  const store = memberStore(createDb(env));
  const actor: Actor = { id: identity.userId, label: identity.userLabel, source: "mcp" };

  const server = new McpServer(
    { name: "iam-associazione", version: "0.1.0" },
    {
      instructions:
        "Gestione degli associati dell'associazione. Usa members_list per leggere, " +
        "members_create/members_update/members_delete per modificare. Ogni modifica è registrata.",
    },
  );

  server.registerTool(
    "members_list",
    {
      title: "Elenca associati",
      description: "Restituisce gli associati registrati, in ordine alfabetico. `query` filtra per nome.",
      inputSchema: z.object({
        query: z.string().optional().describe("Filtro opzionale sul nome"),
      }),
      annotations: { readOnlyHint: true },
    },
    async ({ query }) => {
      assertScope(identity, "members:read");
      const list = await store.list(query);
      return json({ count: list.length, members: list });
    },
  );

  server.registerTool(
    "members_get",
    {
      title: "Leggi associato",
      description: "Legge un singolo associato dato il suo id.",
      inputSchema: z.object({ id: z.string().describe("Id dell'associato") }),
      annotations: { readOnlyHint: true },
    },
    async ({ id }) => {
      assertScope(identity, "members:read");
      const member = await store.get(id);
      if (!member) return json({ found: false, id, message: "Associato non trovato." });
      return json({ found: true, member });
    },
  );

  server.registerTool(
    "members_create",
    {
      title: "Registra associato",
      description: "Registra un nuovo associato a partire dal nome.",
      inputSchema: z.object({ name: z.string().describe("Nome e cognome dell'associato") }),
      annotations: { readOnlyHint: false, idempotentHint: false },
    },
    async ({ name }) => {
      assertScope(identity, "members:write");
      const member = await store.create(name, actor);
      return json({ created: true, member });
    },
  );

  server.registerTool(
    "members_update",
    {
      title: "Rinomina associato",
      description: "Cambia il nome di un associato esistente.",
      inputSchema: z.object({
        id: z.string().describe("Id dell'associato"),
        name: z.string().describe("Nuovo nome"),
      }),
      annotations: { readOnlyHint: false, idempotentHint: true },
    },
    async ({ id, name }) => {
      assertScope(identity, "members:write");
      const member = await store.rename(id, name, actor);
      return json({ updated: true, member });
    },
  );

  server.registerTool(
    "members_delete",
    {
      title: "Elimina associato",
      description: "Elimina definitivamente un associato. Operazione irreversibile.",
      inputSchema: z.object({ id: z.string().describe("Id dell'associato da eliminare") }),
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true },
    },
    async ({ id }) => {
      assertScope(identity, "members:write");
      const member = await store.remove(id, actor);
      return json({ deleted: true, member });
    },
  );

  return server;
}
