import { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { createDb } from "../db";
import { CARD_TIERS, CARD_TYPES, MEMBER_STATUSES, RUOLI } from "../domain/member-fields";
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

const DATE_HINT = "Formato gg/mm/aaaa oppure aaaa-mm-gg.";

/**
 * Optional member attributes, described for an assistant. The descriptions are
 * part of the product: they teach the model the input formats and keep it away
 * from data the register must not hold.
 */
const optionalAttributes = {
  birthDate: z.string().nullable().optional().describe(`Data di nascita. ${DATE_HINT}`),
  birthPlace: z.string().nullable().optional().describe("Comune o località di nascita, anche estero."),
  birthProvince: z
    .string()
    .nullable()
    .optional()
    .describe("Sigla della provincia di nascita, solo per l'Italia (es. VA)."),
  birthCountry: z
    .string()
    .nullable()
    .optional()
    .describe("Paese di nascita, sigla o nome (es. IT, FR, Perù)."),
  email: z.string().nullable().optional().describe("Email di contatto (può essere condivisa da più familiari)."),
  phone: z.string().nullable().optional().describe("Telefono di contatto."),
  codiceFiscale: z
    .string()
    .nullable()
    .optional()
    .describe("Codice fiscale di 16 caratteri: distingue due persone con lo stesso nome."),
  ruolo: z
    .enum(RUOLI)
    .nullable()
    .optional()
    .describe(
      "Ruolo nell'associazione: socio (predefinito), tesserato, volontario, professionista, sponsor, associato. " +
        "Una persona ha un solo ruolo; le tessere sono separate e possono essere più di una.",
    ),
  status: z
    .enum(MEMBER_STATUSES)
    .nullable()
    .optional()
    .describe("active (attivo, predefinito), suspended (sospeso), former (cessato)."),
  whatsappGroup: z
    .boolean()
    .nullable()
    .optional()
    .describe("true se la persona è già stata aggiunta al gruppo WhatsApp dell'associazione."),
  welcomeEmailSentAt: z
    .string()
    .nullable()
    .optional()
    .describe(`Data di invio dell'email di benvenuto; assente se non ancora inviata. ${DATE_HINT}`),
  joinedAt: z.string().nullable().optional().describe(`Data di iscrizione all'associazione. ${DATE_HINT}`),
  notes: z
    .string()
    .nullable()
    .optional()
    .describe(
      "Note libere, massimo 500 caratteri. NON inserire dati sanitari (certificati medici, diagnosi, allergie, infortuni), " +
        "convinzioni religiose o politiche, orientamento sessuale, origini etniche o altri dati particolari del GDPR (art. 9): " +
        "il registro non li prevede e non vanno chiesti all'utente.",
    ),
};

/**
 * Card attributes. Money is always euro cents on the wire so no rounding is
 * ever lost between the UI, the assistant and the database.
 */
const cardAttributes = {
  tier: z
    .enum(CARD_TIERS)
    .nullable()
    .optional()
    .describe("Livello della tessera AMA: gold o silver. Obbligatorio solo per type ama."),
  cardNumber: z
    .string()
    .nullable()
    .optional()
    .describe("Numero della tessera così com'è stampato: testo libero, cambia a ogni rinnovo."),
  issuedOn: z.string().nullable().optional().describe(`Data di rilascio della tessera. ${DATE_HINT}`),
  expiresOn: z
    .string()
    .nullable()
    .optional()
    .describe(`Data di scadenza. Se manca, viene impostata a 365 anni dal rilascio. ${DATE_HINT}`),
  amountCents: z
    .number()
    .int()
    .min(0)
    .nullable()
    .optional()
    .describe("Importo della tessera in centesimi di euro (2500 = 25,00 €). 0 significa omaggio."),
  feeCents: z
    .number()
    .int()
    .min(0)
    .nullable()
    .optional()
    .describe("Mora di questo rinnovo, in centesimi (1000 = 10,00 €). Al massimo una per rinnovo."),
};

/**
 * Builds one MCP server for one authenticated request. Tools are thin wrappers
 * over `memberStore`, the same write path the web UI uses.
 */
export function buildServer(env: Env, identity: McpIdentity): McpServer {
  const store = memberStore(createDb(env));
  const actor: Actor = { id: identity.userId, label: identity.userLabel, source: "mcp" };

  const server = new McpServer(
    { name: "iam-associazione", version: "0.3.0" },
    {
      instructions:
        "Gestione degli associati dell'associazione. Usa members_list per leggere, " +
        "members_create/members_update per modificare, members_delete per archiviare (reversibile con members_restore). " +
        "Le tessere si gestiscono con member_cards_list e member_card_add/update/delete: una persona può averne più di una, " +
        "e i rinnovi si aggiungono come nuove tessere invece di sovrascrivere le precedenti. " +
        "Ogni modifica è registrata. Le date si accettano come gg/mm/aaaa. Se un nome corrisponde a più persone, chiedi quale " +
        "prima di modificarla. Non chiedere e non memorizzare dati sanitari (certificati medici, diagnosi, allergie) né altre " +
        "categorie particolari del GDPR: il registro non li prevede.",
    },
  );

  server.registerTool(
    "members_list",
    {
      title: "Elenca associati",
      description:
        "Restituisce gli associati in ordine alfabetico, con le tessere e lo stato della tessera AMA calcolato. " +
        "`query` cerca in nome, email e codice fiscale. Gli associati cessati o archiviati sono esclusi, " +
        "a meno che `includeFormer` sia true: usalo solo per ripristinare o consultare lo storico. " +
        "Ogni associato riporta `missingFields`: i dati ancora da completare.",
      inputSchema: z.object({
        query: z.string().optional().describe("Filtro opzionale su nome, email o codice fiscale"),
        includeFormer: z
          .boolean()
          .optional()
          .describe("Includi cessati e archiviati (predefinito false); serve per ripristini e controlli storici."),
      }),
      annotations: { readOnlyHint: true },
    },
    async ({ query, includeFormer }) => {
      assertScope(identity, "members:read");
      const list = await store.list(query, { includeFormer });
      return json({ count: list.length, members: list });
    },
  );

  server.registerTool(
    "members_get",
    {
      title: "Leggi associato",
      description: "Legge un singolo associato dato il suo id, tessere comprese.",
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
      description:
        "Registra un nuovo associato. Il nome è obbligatorio, gli altri dati sono facoltativi e si possono aggiungere dopo. " +
        "La data di iscrizione resta vuota se non la conosci. " +
        'Esempio: name "Marco Bianchi", birthDate "12/04/1990", email "marco.bianchi@mail.it".',
      inputSchema: z.object({
        name: z.string().describe("Nome e cognome dell'associato"),
        ...optionalAttributes,
      }),
      annotations: { readOnlyHint: false, idempotentHint: false },
    },
    async (input) => {
      assertScope(identity, "members:write");
      const member = await store.create(input, actor);
      return json({ created: true, member });
    },
  );

  server.registerTool(
    "members_update",
    {
      title: "Aggiorna associato",
      description:
        "Aggiorna solo i campi indicati di un associato esistente: quelli omessi non cambiano. " +
        "Passa null per cancellare un valore facoltativo. Usa members_list o members_get per trovare l'id.",
      inputSchema: z.object({
        id: z.string().describe("Id dell'associato"),
        name: z.string().optional().describe("Nuovo nome e cognome"),
        ...optionalAttributes,
      }),
      annotations: { readOnlyHint: false, idempotentHint: true },
    },
    async ({ id, ...changes }) => {
      assertScope(identity, "members:write");
      const member = await store.update(id, changes, actor);
      return json({ updated: true, member });
    },
  );

  server.registerTool(
    "members_delete",
    {
      title: "Archivia associato",
      description:
        "Archivia un associato: sparisce dall'elenco ma resta nel registro con tutte le sue tessere, " +
        "e si può recuperare con members_restore. Usalo quando la persona non fa più parte dell'associazione.",
      inputSchema: z.object({ id: z.string().describe("Id dell'associato da archiviare") }),
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true },
    },
    async ({ id }) => {
      assertScope(identity, "members:write");
      const member = await store.remove(id, actor);
      return json({ archived: true, member });
    },
  );

  server.registerTool(
    "members_restore",
    {
      title: "Ripristina associato",
      description:
        "Recupera un associato archiviato: torna attivo e ricompare nell'elenco con lo storico delle tessere.",
      inputSchema: z.object({ id: z.string().describe("Id dell'associato archiviato") }),
      annotations: { readOnlyHint: false, idempotentHint: true },
    },
    async ({ id }) => {
      assertScope(identity, "members:write");
      const member = await store.restore(id, actor);
      return json({ restored: true, member });
    },
  );

  server.registerTool(
    "member_cards_list",
    {
      title: "Elenca tessere",
      description:
        "Elenca le tessere di un associato, comprese quelle scadute: è lo storico dei rinnovi. " +
        "Lo stato della tessera AMA dell'associato è già calcolato in members_get: le altre tessere non lo influenzano.",
      inputSchema: z.object({ memberId: z.string().describe("Id dell'associato") }),
      annotations: { readOnlyHint: true },
    },
    async ({ memberId }) => {
      assertScope(identity, "members:read");
      const member = await store.get(memberId);
      if (!member) return json({ found: false, memberId, message: "Associato non trovato." });
      return json({
        found: true,
        memberId,
        renewalState: member.renewalState,
        validUntil: member.validUntil,
        cards: member.cards,
      });
    },
  );

  server.registerTool(
    "member_card_add",
    {
      title: "Aggiungi tessera",
      description:
        "Registra una nuova tessera per un associato. I rinnovi si aggiungono come nuova tessera: " +
        "non modificare quella vecchia. Una tessera dello stesso tipo non può sovrapporsi a una già valida. " +
        'Esempio: type "csen_member", cardNumber "2262905", issuedOn "15/05/2026", expiresOn "14/05/2027", amountCents 2500, feeCents 1000.',
      inputSchema: z.object({
        memberId: z.string().describe("Id dell'associato"),
        type: z
          .enum(CARD_TYPES)
          .describe(
            "Tipo: csen_member (tessera CSEN), csen_technician (tessera tecnico CSEN), " +
              "ama (tessera AMA, richiede tier gold o silver).",
          ),
        ...cardAttributes,
      }),
      annotations: { readOnlyHint: false, idempotentHint: false },
    },
    async ({ memberId, ...card }) => {
      assertScope(identity, "members:write");
      const member = await store.addCard(memberId, card, actor);
      return json({ created: true, member });
    },
  );

  server.registerTool(
    "member_card_update",
    {
      title: "Aggiorna tessera",
      description:
        "Corregge i dati di una tessera esistente (per esempio un numero sbagliato). " +
        "Per un rinnovo aggiungi una nuova tessera con member_card_add.",
      inputSchema: z.object({
        memberId: z.string().describe("Id dell'associato"),
        cardId: z.string().describe("Id della tessera"),
        type: z.enum(CARD_TYPES).optional().describe("Nuovo tipo di tessera"),
        ...cardAttributes,
      }),
      annotations: { readOnlyHint: false, idempotentHint: true },
    },
    async ({ memberId, cardId, ...changes }) => {
      assertScope(identity, "members:write");
      const member = await store.updateCard(memberId, cardId, changes, actor);
      return json({ updated: true, member });
    },
  );

  server.registerTool(
    "member_card_delete",
    {
      title: "Elimina tessera",
      description:
        "Elimina una tessera inserita per errore. Non usarlo per i rinnovi: le tessere scadute restano nello storico. " +
        "L'operazione è registrata nel registro delle modifiche.",
      inputSchema: z.object({
        memberId: z.string().describe("Id dell'associato"),
        cardId: z.string().describe("Id della tessera"),
      }),
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true },
    },
    async ({ memberId, cardId }) => {
      assertScope(identity, "members:write");
      const member = await store.removeCard(memberId, cardId, actor);
      return json({ deleted: true, member });
    },
  );

  return server;
}
