import { McpServer } from "@modelcontextprotocol/server";
import { createDb } from "../db";
import { catalogStore } from "../domain/catalog";
import { editionLinkStore } from "../domain/edition-links";
import { memberStore } from "../domain/members";
import { numeratorStore } from "../domain/numerators";
import { participationStore } from "../domain/participations";
import type { Env } from "../env";
import { registerCatalogTools } from "./tools/catalog";
import { registerEditionLinkTools } from "./tools/edition-links";
import { registerMemberTools } from "./tools/members";
import { registerParticipationTools } from "./tools/participations";
import type { McpIdentity, McpToolbox } from "./toolkit";

export type { McpIdentity } from "./toolkit";

/**
 * Product copy, not a comment: it teaches the model the register's shape, the
 * numbering rule and the data it must never ask for.
 */
const INSTRUCTIONS =
  "Gestione degli associati dell'associazione. Usa members_list per leggere, " +
  "members_create/members_update per modificare, members_delete per archiviare (reversibile con members_restore). " +
  "Le tessere si gestiscono con member_cards_list e member_card_add/update/delete: una persona può averne più di una, " +
  "e i rinnovi si aggiungono come nuove tessere invece di sovrascrivere le precedenti. " +
  "La numerazione delle tessere è progressiva per tipo quando esiste un numeratore attivo: card_number_next dice il " +
  "prossimo numero e member_card_add lo assegna avanzando il numeratore insieme alla creazione della tessera; per farlo " +
  "assegnare dal registro ometti cardNumber, altrimenti passa il numero restituito da card_number_next. " +
  "Non inventare un numero che il numeratore deve dare. " +
  "I servizi (catalogo) e le loro edizioni si leggono con services_list ed editions_list, si creano e modificano con " +
  "service_* ed edition_*. Ogni edizione ha un titolo facoltativo e può avere zero o più link web: edition_links_list, " +
  "edition_link_create/update/delete/restore. edition_delete archivia l'edizione (reversibile con edition_restore): con iscrizioni attive " +
  "serve cascade, che le annulla prima di archiviare. Le iscrizioni a un'edizione si gestiscono con participations_list e participation_add/update: " +
  "il regime IVA è calcolato dal registro (associato attivo con tessera valida alla data dell'edizione) e, quando il " +
  "registro non basta, resta \"Da determinare\" finché una persona non decide con participation_vat e un motivo. " +
  "Ogni modifica è registrata. Le date si accettano come gg/mm/aaaa. Se un nome corrisponde a più persone, chiedi quale " +
  "prima di modificarla. Non chiedere e non memorizzare dati sanitari (certificati medici, diagnosi, allergie) né altre " +
  "categorie particolari del GDPR: il registro non li prevede.";

/**
 * Builds one MCP server for one authenticated request. Each tool family is one
 * registration block over the stores the web UI writes through, so validation,
 * timestamps and auditing cannot drift between the two front doors.
 */
export function buildServer(env: Env, identity: McpIdentity): McpServer {
  const db = createDb(env);
  const toolbox: McpToolbox = {
    identity,
    actor: { id: identity.userId, label: identity.userLabel, source: "mcp" },
    members: memberStore(db),
    numbers: numeratorStore(db),
    catalog: catalogStore(db),
    links: editionLinkStore(db),
    registrations: participationStore(db),
  };

  const server = new McpServer(
    { name: "gest-associazione", version: "0.3.0" },
    { instructions: INSTRUCTIONS },
  );

  registerMemberTools(server, toolbox);
  registerCatalogTools(server, toolbox);
  registerEditionLinkTools(server, toolbox);
  registerParticipationTools(server, toolbox);

  return server;
}
