import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { CONTRIBUTION_KINDS, VAT_REGIMES } from "../../domain/catalog-fields";
import { assertScope, json, type McpToolbox } from "../toolkit";

/** Editions' rosters and members' service history, including the VAT decision. */
export function registerParticipationTools(server: McpServer, toolbox: McpToolbox): void {
  const { identity, actor, registrations } = toolbox;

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
      if (editionId && !memberId) {
        const participations = await registrations.listByEdition(editionId);
        return json({ count: participations.length, participations });
      }
      if (memberId && !editionId) {
        const participations = await registrations.listByMember(memberId);
        return json({ count: participations.length, participations });
      }
      return json({ error: "Indica esattamente uno tra editionId e memberId." });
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
}
