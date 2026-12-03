import { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { createDb } from "../db";
import {
  CONTRIBUTION_KINDS,
  ISSUERS,
  SERVICE_CATEGORIES,
  VAT_REGIMES,
} from "../domain/catalog-fields";
import { catalogStore } from "../domain/catalog";
import { CARD_TIERS, CARD_TYPES, MEMBER_STATUSES, RUOLI } from "../domain/member-fields";
import { memberStore, type Actor } from "../domain/members";
import { numeratorStore } from "../domain/numerators";
import { participationStore } from "../domain/participations";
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
    .describe(
      "Numero della tessera così com'è stampato: testo libero, cambia a ogni rinnovo. " +
        "Se per il tipo esiste un numeratore attivo (vedi card_number_next) puoi ometterlo: lo assegna il registro.",
    ),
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
  const db = createDb(env);
  const store = memberStore(db);
  const numbers = numeratorStore(db);
  const catalog = catalogStore(db);
  const registrations = participationStore(db);
  const actor: Actor = { id: identity.userId, label: identity.userLabel, source: "mcp" };

  const server = new McpServer(
    { name: "iam-associazione", version: "0.3.0" },
    {
      instructions:
        "Gestione degli associati dell'associazione. Usa members_list per leggere, " +
        "members_create/members_update per modificare, members_delete per archiviare (reversibile con members_restore). " +
        "Le tessere si gestiscono con member_cards_list e member_card_add/update/delete: una persona può averne più di una, " +
        "e i rinnovi si aggiungono come nuove tessere invece di sovrascrivere le precedenti. " +
        "La numerazione delle tessere è progressiva per tipo quando esiste un numeratore attivo: card_number_next dice il " +
        "prossimo numero e member_card_add lo assegna avanzando il numeratore insieme alla creazione della tessera; per farlo " +
        "assegnare dal registro ometti cardNumber, altrimenti passa il numero restituito da card_number_next. " +
        "Non inventare un numero che il numeratore deve dare. " +
        "I servizi (catalogo) e le loro edizioni si leggono con services_list ed editions_list, si creano e modificano con " +
        "service_* ed edition_*. edition_delete archivia l'edizione (reversibile con edition_restore): con iscrizioni attive " +
        "serve cascade, che le annulla prima di archiviare. Le iscrizioni a un'edizione si gestiscono con participations_list e participation_add/update: " +
        "il regime IVA è calcolato dal registro (associato attivo con tessera valida alla data dell'edizione) e, quando il " +
        "registro non basta, resta \"Da determinare\" finché una persona non decide con participation_vat e un motivo. " +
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
        "Numerazione: chiama card_number_next per il tipo scelto. Se restituisce un numero, ometti cardNumber (lo assegna " +
        "il registro e il numeratore avanza nella stessa transazione) oppure passa quel numero esatto; un numero diverso " +
        "viene salvato così com'è e non tocca il numeratore. " +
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
    "card_number_next",
    {
      title: "Prossimo numero tessera",
      description:
        "Restituisce il prossimo numero progressivo per un tipo di tessera, se per quel tipo esiste un numeratore attivo. " +
        "Leggere il numero non lo consuma: avanza solo quando member_card_add crea la tessera. " +
        "nextNumber null significa che non c'è un numeratore attivo: in quel caso chiedi il numero all'utente o lascia vuoto. " +
        'Esempio: type "ama".',
      inputSchema: z.object({
        type: z
          .enum(CARD_TYPES)
          .describe("Tipo di tessera di cui serve il prossimo numero: ama, csen_member, csen_technician."),
      }),
      annotations: { readOnlyHint: true },
    },
    async ({ type }) => {
      assertScope(identity, "members:read");
      return json(await numbers.nextNumber(type));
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

  server.registerTool(
    "services_list",
    {
      title: "Elenca servizi",
      description:
        "Restituisce il catalogo dei servizi (Evento, Retreat, Formazione, Team building) con descrizione. " +
        "Per le date e i luoghi usa editions_list.",
      inputSchema: z.object({}),
      annotations: { readOnlyHint: true },
    },
    async () => {
      assertScope(identity, "members:read");
      const services = await catalog.listServices();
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
        "Elimina una voce di catalogo senza edizioni. Se ha edizioni registrate l'operazione è rifiutata: " +
        "le iscrizioni passate non si cancellano.",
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
    "editions_list",
    {
      title: "Elenca edizioni",
      description:
        "Elenca le edizioni datate, con servizio, luogo, ente di inquadramento e prezzo proposto. " +
        "`upcoming` limita alle edizioni non ancora iniziate; le edizioni archiviate sono escluse " +
        "a meno che `includeArchived` sia true.",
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

  server.registerTool(
    "participations_list",
    {
      title: "Elenca iscrizioni",
      description:
        "Elenca le iscrizioni di un'edizione (il roster) oppure lo storico servizi di un associato. " +
        "Indica esattamente uno tra editionId e memberId. Ogni riga riporta importo, contribuzione e il regime " +
        "IVA congelato con la sua motivazione; \"Da determinare\" significa che il registro non basta e serve una scelta.",
      inputSchema: z.object({
        editionId: z.string().optional().describe("Id dell'edizione: restituisce gli iscritti"),
        memberId: z.string().optional().describe("Id dell'associato: restituisce il suo storico servizi"),
      }),
      annotations: { readOnlyHint: true },
    },
    async ({ editionId, memberId }) => {
      assertScope(identity, "members:read");
      if ((editionId ? 1 : 0) + (memberId ? 1 : 0) !== 1) {
        return json({ error: "Indica esattamente uno tra editionId e memberId." });
      }
      const participations = editionId
        ? await registrations.listByEdition(editionId)
        : await registrations.listByMember(memberId as string);
      return json({ count: participations.length, participations });
    },
  );

  server.registerTool(
    "participation_add",
    {
      title: "Iscrivi associato",
      description:
        "Iscrive un associato a un'edizione. Il regime IVA è calcolato dal registro e congelato: non si indica a mano. " +
        "Se il registro non basta resta \"Da determinare\". `free` impone importo 0; una donazione non è una quota. " +
        'Esempio: editionId "…", memberId "…", contributionKind "standard", amountCents 4500.',
      inputSchema: z.object({
        editionId: z.string().describe("Id dell'edizione"),
        memberId: z.string().describe("Id dell'associato da iscrivere"),
        contributionKind: z
          .enum(CONTRIBUTION_KINDS)
          .optional()
          .describe("standard (quota, predefinito), donation (donazione), free (gratuito)."),
        amountCents: z
          .number()
          .int()
          .min(0)
          .nullable()
          .optional()
          .describe("Importo concordato in centesimi (4500 = 45,00 €). Vuoto se non ancora deciso."),
        notes: z.string().nullable().optional().describe("Note, massimo 500 caratteri."),
      }),
      annotations: { readOnlyHint: false, idempotentHint: false },
    },
    async ({ editionId, ...input }) => {
      assertScope(identity, "members:write");
      const participation = await registrations.create(editionId, input, actor);
      return json({ created: true, participation });
    },
  );

  server.registerTool(
    "participation_update",
    {
      title: "Aggiorna iscrizione",
      description:
        "Aggiorna importo, contribuzione o note di un'iscrizione, oppure la annulla/ripristina con `cancelled`. " +
        "Cambiare la contribuzione ricalcola il regime IVA: un'eventuale forzatura precedente viene sostituita.",
      inputSchema: z.object({
        id: z.string().describe("Id dell'iscrizione"),
        contributionKind: z.enum(CONTRIBUTION_KINDS).optional().describe("Nuova contribuzione"),
        amountCents: z.number().int().min(0).nullable().optional().describe("Nuovo importo in centesimi"),
        notes: z.string().nullable().optional().describe("Nuove note (null le cancella)"),
        cancelled: z
          .boolean()
          .optional()
          .describe("true annulla l'iscrizione, false la ripristina. Reversibile."),
      }),
      annotations: { readOnlyHint: false, idempotentHint: true },
    },
    async ({ id, ...changes }) => {
      assertScope(identity, "members:write");
      const participation = await registrations.update(id, changes, actor);
      return json({ updated: true, participation });
    },
  );

  server.registerTool(
    "participation_vat",
    {
      title: "Regime IVA iscrizione",
      description:
        "Senza `vatRegime` ricalcola il regime dal registro (tessere e stato associato alla data dell'edizione). " +
        "Con `vatRegime` congela una scelta esplicita e richiede `vatNote`: il motivo resta scritto e ogni forzatura è registrata.",
      inputSchema: z.object({
        id: z.string().describe("Id dell'iscrizione"),
        vatRegime: z
          .enum(VAT_REGIMES)
          .optional()
          .describe("not_subject (fuori campo), exempt (esente), taxable (imponibile). Omesso = ricalcola."),
        vatNote: z
          .string()
          .nullable()
          .optional()
          .describe("Motivo della scelta, obbligatorio quando vatRegime è indicato (max 200 caratteri)."),
      }),
      annotations: { readOnlyHint: false, idempotentHint: true },
    },
    async ({ id, ...decision }) => {
      assertScope(identity, "members:write");
      const participation = await registrations.decideVat(id, decision, actor);
      return json({ updated: true, participation });
    },
  );

  return server;
}
