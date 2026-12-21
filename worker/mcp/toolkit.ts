import type { McpScope } from "../auth";
import type { Actor } from "../domain/audit";
import type { CatalogStore } from "../domain/catalog";
import type { EditionLinkStore } from "../domain/edition-links";
import type { MemberStore } from "../domain/members";
import type { NumeratorStore } from "../domain/numerators";
import type { ParticipationStore } from "../domain/participations";

/** Who is calling: the token's user, client and granted scopes. */
export interface McpIdentity {
  userId: string | null;
  userLabel: string;
  clientId: string;
  scopes: Set<string>;
}

/**
 * Everything the tool families need, resolved once per authenticated request:
 * the same stores the web UI writes through, so both front doors share every
 * rule, timestamp and audit line.
 */
export interface McpToolbox {
  identity: McpIdentity;
  actor: Actor;
  members: MemberStore;
  numbers: NumeratorStore;
  catalog: CatalogStore;
  links: EditionLinkStore;
  registrations: ParticipationStore;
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

/** Reads and writes are separate scopes, so every tool names the one it needs. */
export function assertScope(identity: McpIdentity, scope: McpScope): void {
  if (!identity.scopes.has(scope)) throw new InsufficientScopeError(scope);
}

/** Every tool answers one JSON text block, which the MCP client parses. */
export function json(payload: unknown) {
  return { content: [{ type: "text" as const, text: JSON.stringify(payload, null, 2) }] };
}

export const DATE_HINT = "Formato gg/mm/aaaa oppure aaaa-mm-gg.";
