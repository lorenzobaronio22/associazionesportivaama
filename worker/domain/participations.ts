import { and, asc, desc, eq, isNull } from "drizzle-orm";
import type { AppDb } from "../db";
import { editions, memberCards, members, participations, services } from "../db/schema";
import { recordAudit, type Actor } from "./audit";
import { assertEditionEditable } from "./catalog-rules";
import {
  vatRegimeLabel,
  type ContributionKind,
  type Issuer,
  type ServiceCategory,
  type VatRegime,
} from "./catalog-fields";
import { NotFoundError } from "./errors";
import {
  ARCHIVED_MEMBER,
  MEMBER_NOT_FOUND,
  MemberError,
  formatChanges,
  formatEuro,
  formatItDate,
  type FieldChange,
} from "./member-rules";
import {
  ParticipationError,
  deriveVatRegime,
  hasContributionChanges,
  normalizeContributionKind,
  normalizeParticipationNotes,
  overrideVatRegime,
  resolveAmount,
  type ParticipationInput,
  type VatDecisionInput,
} from "./participation-rules";

export const PARTICIPATION_NOT_FOUND = "Iscrizione non trovata.";
export const ALREADY_ENROLLED = "L'associato è già iscritto a questa edizione.";
export const CANCELLED_PARTICIPATION =
  "L'iscrizione è annullata: ripristinala prima di modificarla.";

export interface Participation {
  id: string;
  editionId: string;
  memberId: string;
  contributionKind: ContributionKind;
  amountCents: number | null;
  vatRegime: VatRegime | null;
  vatBasis: string | null;
  cancelledAt: string | null;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
}

/** A registration as both the roster and the member history need to read it. */
export interface ParticipationView extends Participation {
  member: { id: string; name: string };
  edition: {
    id: string;
    startsOn: string;
    endsOn: string | null;
    location: string | null;
    issuer: Issuer | null;
    serviceId: string;
  };
  service: { id: string; name: string; category: ServiceCategory };
}

const viewSelection = {
  participation: participations,
  memberName: members.name,
  editionStartsOn: editions.startsOn,
  editionEndsOn: editions.endsOn,
  editionLocation: editions.location,
  editionIssuer: editions.issuer,
  serviceId: services.id,
  serviceName: services.name,
  serviceCategory: services.category,
};

type ViewRow = {
  participation: typeof participations.$inferSelect;
  memberName: string;
  editionStartsOn: string;
  editionEndsOn: string | null;
  editionLocation: string | null;
  editionIssuer: Issuer | null;
  serviceId: string;
  serviceName: string;
  serviceCategory: ServiceCategory;
};

function toView(row: ViewRow): ParticipationView {
  const rowParticipation = row.participation;
  return {
    id: rowParticipation.id,
    editionId: rowParticipation.editionId,
    memberId: rowParticipation.memberId,
    contributionKind: rowParticipation.contributionKind,
    amountCents: rowParticipation.amountCents,
    vatRegime: rowParticipation.vatRegime,
    vatBasis: rowParticipation.vatBasis,
    cancelledAt: rowParticipation.cancelledAt
      ? new Date(rowParticipation.cancelledAt).toISOString()
      : null,
    notes: rowParticipation.notes,
    createdAt: new Date(rowParticipation.createdAt).toISOString(),
    updatedAt: new Date(rowParticipation.updatedAt).toISOString(),
    member: { id: rowParticipation.memberId, name: row.memberName },
    edition: {
      id: rowParticipation.editionId,
      startsOn: row.editionStartsOn,
      endsOn: row.editionEndsOn,
      location: row.editionLocation,
      issuer: row.editionIssuer,
      serviceId: row.serviceId,
    },
    service: { id: row.serviceId, name: row.serviceName, category: row.serviceCategory },
  };
}

/**
 * The write path for participations. It reads members and cards directly
 * (reads, never writes) so the derived VAT regime always sees the same
 * documents the member screen shows.
 */
export function participationStore(db: AppDb) {
  /** Everything the VAT rule needs about one member, read once. */
  const membershipOf = async (memberId: string) => {
    const [row] = await db.select().from(members).where(eq(members.id, memberId)).limit(1);
    if (!row) throw new NotFoundError(MEMBER_NOT_FOUND);
    if (row.deletedAt) throw new MemberError(ARCHIVED_MEMBER);

    const cards = await db.select().from(memberCards).where(eq(memberCards.memberId, memberId));
    return {
      member: {
        status: row.status,
        joinedAt: row.joinedAt,
        deletedAt: row.deletedAt ? new Date(row.deletedAt).toISOString() : null,
      },
      cards,
      name: row.name,
    };
  };

  const editionOf = async (editionId: string) => {
    const [row] = await db
      .select({ edition: editions, serviceName: services.name, serviceCategory: services.category })
      .from(editions)
      .innerJoin(services, eq(editions.serviceId, services.id))
      .where(eq(editions.id, editionId))
      .limit(1);
    if (!row) throw new NotFoundError("Edizione non trovata.");
    return row;
  };

  const readView = async (id: string): Promise<ParticipationView | null> => {
    const [row] = await db
      .select(viewSelection)
      .from(participations)
      .innerJoin(editions, eq(participations.editionId, editions.id))
      .innerJoin(services, eq(editions.serviceId, services.id))
      .innerJoin(members, eq(participations.memberId, members.id))
      .where(eq(participations.id, id))
      .limit(1);
    return row ? toView(row) : null;
  };

  const derive = async (memberId: string, editionDate: string, kind: ContributionKind) => {
    const { member, cards } = await membershipOf(memberId);
    return deriveVatRegime({
      contributionKind: kind,
      member,
      cards: cards.map((card) => ({
        type: card.type,
        tier: card.tier,
        cardNumber: card.cardNumber,
        issuedOn: card.issuedOn,
        expiresOn: card.expiresOn,
      })),
      editionDate,
    });
  };

  return {
    async listByEdition(editionId: string): Promise<ParticipationView[]> {
      const rows = await db
        .select(viewSelection)
        .from(participations)
        .innerJoin(editions, eq(participations.editionId, editions.id))
        .innerJoin(services, eq(editions.serviceId, services.id))
        .innerJoin(members, eq(participations.memberId, members.id))
        .where(eq(participations.editionId, editionId))
        .orderBy(asc(members.name));
      return rows.map(toView);
    },

    /** Most recent edition first: the member screen reads like a history. */
    async listByMember(memberId: string): Promise<ParticipationView[]> {
      const rows = await db
        .select(viewSelection)
        .from(participations)
        .innerJoin(editions, eq(participations.editionId, editions.id))
        .innerJoin(services, eq(editions.serviceId, services.id))
        .innerJoin(members, eq(participations.memberId, members.id))
        .where(eq(participations.memberId, memberId))
        .orderBy(desc(editions.startsOn));
      return rows.map(toView);
    },

    get: readView,

    async create(editionId: string, input: ParticipationInput, actor: Actor): Promise<ParticipationView> {
      const { edition, serviceName } = await editionOf(editionId);
      assertEditionEditable(edition.deletedAt ? new Date(edition.deletedAt).toISOString() : null);

      const memberId = input.memberId?.trim();
      if (!memberId) throw new ParticipationError("Indica l'associato da iscrivere.");
      const { name: memberName } = await membershipOf(memberId);

      const [clash] = await db
        .select({ id: participations.id })
        .from(participations)
        .where(
          and(
            eq(participations.editionId, editionId),
            eq(participations.memberId, memberId),
            isNull(participations.cancelledAt),
          ),
        )
        .limit(1);
      if (clash) throw new ParticipationError(ALREADY_ENROLLED);

      const contributionKind = normalizeContributionKind(input.contributionKind, "standard");
      const amountCents = resolveAmount(contributionKind, input.amountCents);
      const notes = normalizeParticipationNotes(input.notes);
      const vat = await derive(memberId, edition.startsOn, contributionKind);

      const now = new Date();
      const id = crypto.randomUUID();
      await db.insert(participations).values({
        id,
        editionId,
        memberId,
        contributionKind,
        amountCents,
        vatRegime: vat.vatRegime,
        vatBasis: vat.vatBasis,
        notes,
        createdAt: now,
        updatedAt: now,
      });
      await recordAudit(
        db,
        actor,
        "participations.create",
        memberId,
        `Iscritto: ${memberName} — ${serviceName} del ${formatItDate(edition.startsOn)} (${vatRegimeLabel(vat.vatRegime)})`,
      );

      const created = await readView(id);
      if (!created) throw new NotFoundError(PARTICIPATION_NOT_FOUND);
      return created;
    },

    /**
     * Updates the contribution and/or cancels the registration. Changing the
     * contribution re-derives the regime (the override is dropped on purpose:
     * a different nature of contribution is a different decision).
     */
    async update(id: string, input: ParticipationInput, actor: Actor): Promise<ParticipationView> {
      const existing = await readView(id);
      if (!existing) throw new NotFoundError(PARTICIPATION_NOT_FOUND);

      const changes: FieldChange[] = [];
      const patch: Partial<typeof participations.$inferInsert> = {};

      if (existing.cancelledAt && hasContributionChanges(input)) {
        throw new ParticipationError(CANCELLED_PARTICIPATION);
      }

      let cancelledChanged = false;
      if (input.cancelled !== undefined) {
        const cancelled = input.cancelled === true;
        if (cancelled && !existing.cancelledAt) {
          patch.cancelledAt = new Date();
          cancelledChanged = true;
        }
        if (!cancelled && existing.cancelledAt) {
          patch.cancelledAt = null;
          cancelledChanged = true;
        }
      }

      if (!existing.cancelledAt && hasContributionChanges(input)) {
        const contributionKind = input.contributionKind
          ? normalizeContributionKind(input.contributionKind, existing.contributionKind)
          : existing.contributionKind;

        const amountProvided = input.amountCents !== undefined;
        const amountCents =
          contributionKind === "free"
            ? amountProvided
              ? resolveAmount(contributionKind, input.amountCents)
              : 0
            : amountProvided
              ? resolveAmount(contributionKind, input.amountCents)
              : existing.amountCents;

        if (contributionKind !== existing.contributionKind) {
          changes.push({
            label: "Contribuzione",
            before: existing.contributionKind,
            after: contributionKind,
          });
        }
        if ((existing.amountCents ?? null) !== (amountCents ?? null)) {
          changes.push({
            label: "Importo",
            before: formatEuro(existing.amountCents),
            after: formatEuro(amountCents),
          });
        }

        if (input.notes !== undefined) {
          const notes = normalizeParticipationNotes(input.notes);
          if ((existing.notes ?? "") !== (notes ?? "")) {
            changes.push({ label: "Note", before: existing.notes, after: notes });
          }
          patch.notes = notes;
        }

        patch.contributionKind = contributionKind;
        patch.amountCents = amountCents;

        if (contributionKind !== existing.contributionKind) {
          const { edition } = await editionOf(existing.editionId);
          const vat = await derive(existing.memberId, edition.startsOn, contributionKind);
          changes.push({
            label: "Regime IVA",
            before: `${vatRegimeLabel(existing.vatRegime)} (${existing.vatBasis ?? "—"})`,
            after: `${vatRegimeLabel(vat.vatRegime)} (${vat.vatBasis})`,
          });
          patch.vatRegime = vat.vatRegime;
          patch.vatBasis = vat.vatBasis;
        }
      }

      if (!cancelledChanged && changes.length === 0) return existing;

      patch.updatedAt = new Date();
      await db.update(participations).set(patch).where(eq(participations.id, id));

      const detail = [
        cancelledChanged ? (patch.cancelledAt ? "Iscrizione annullata" : "Iscrizione ripristinata") : null,
        changes.length > 0 ? formatChanges(changes) : null,
      ]
        .filter(Boolean)
        .join("; ");
      await recordAudit(
        db,
        actor,
        "participations.update",
        existing.memberId,
        `${existing.member.name}: ${detail}`,
      );

      const updated = await readView(id);
      if (!updated) throw new NotFoundError(PARTICIPATION_NOT_FOUND);
      return updated;
    },

    /**
     * Recomputes the regime from the register, or freezes an explicit choice
     * with its note. This is the only way a regime changes.
     */
    async decideVat(id: string, input: VatDecisionInput, actor: Actor): Promise<ParticipationView> {
      const existing = await readView(id);
      if (!existing) throw new NotFoundError(PARTICIPATION_NOT_FOUND);
      if (existing.cancelledAt) throw new ParticipationError(CANCELLED_PARTICIPATION);

      let decision: { vatRegime: VatRegime | null; vatBasis: string };
      if (input.vatRegime === undefined || input.vatRegime === null || input.vatRegime === "") {
        const { edition } = await editionOf(existing.editionId);
        decision = await derive(existing.memberId, edition.startsOn, existing.contributionKind);
      } else {
        decision = overrideVatRegime(input.vatRegime, input.vatNote);
      }

      await db
        .update(participations)
        .set({ vatRegime: decision.vatRegime, vatBasis: decision.vatBasis, updatedAt: new Date() })
        .where(eq(participations.id, id));
      await recordAudit(
        db,
        actor,
        "participations.vat",
        existing.memberId,
        `${existing.member.name} — ${existing.service.name} del ${formatItDate(existing.edition.startsOn)}: ` +
          `${vatRegimeLabel(existing.vatRegime)} → ${vatRegimeLabel(decision.vatRegime)} (${decision.vatBasis})`,
      );

      const updated = await readView(id);
      if (!updated) throw new NotFoundError(PARTICIPATION_NOT_FOUND);
      return updated;
    },
  };
}

export type ParticipationStore = ReturnType<typeof participationStore>;
