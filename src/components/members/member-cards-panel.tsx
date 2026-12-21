import { Pencil, Plus, Trash2 } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";

import { MemberCardForm } from "@/components/members/member-card-form";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Empty, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { Spinner } from "@/components/ui/spinner";
import { api, type CardInput, type CardNumerator, type Member, type MemberCard } from "@/lib/api";
import { formatDay, formatEuro, messageOf, readCents } from "@/lib/format";
import { CARD_TIER_LABELS, CARD_TYPE_LABELS, type CardType } from "@/lib/member-fields";
import { cardFieldErrorsOf, cardFormFrom, emptyCardForm, type CardForm } from "@/lib/member-form";

export interface MemberCardsPanelProps {
  member: Member;
  /** The member as the write returned it, so the dialog and the list stay in step. */
  onSaved: (member: Member) => void;
}

/**
 * Card history plus the add/edit form for one member. The panel owns its draft,
 * its errors and its numerator probe: the member is the only thing it needs
 * from outside, and it reports the saved record back up.
 */
export function MemberCardsPanel({ member, onSaved }: MemberCardsPanelProps) {
  const [cardDraft, setCardDraft] = useState<{ id: string | null; form: CardForm } | null>(null);
  const [removingCardId, setRemovingCardId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [tierError, setTierError] = useState<string | null>(null);
  const [datesError, setDatesError] = useState<string | null>(null);
  const [amountError, setAmountError] = useState<string | null>(null);
  const [feeError, setFeeError] = useState<string | null>(null);
  /** Active numerators, so the card form only offers the number it can fill. */
  const [numerators, setNumerators] = useState<CardNumerator[]>([]);
  const [fillingNumber, setFillingNumber] = useState(false);

  const loadNumerators = useCallback(async () => {
    try {
      const { numerators: list } = await api.listNumerators();
      setNumerators(list);
    } catch {
      // The quick button is a convenience: without the list it stays hidden.
      setNumerators([]);
    }
  }, []);

  useEffect(() => {
    void loadNumerators();
  }, [loadNumerators]);

  /** Only an active numerator can hand the card its next number. */
  function hasActiveNumerator(type: CardType): boolean {
    return numerators.some((numerator) => numerator.cardType === type && !numerator.deletedAt);
  }

  function startAddCard() {
    setRemovingCardId(null);
    setTierError(null);
    setDatesError(null);
    setAmountError(null);
    setFeeError(null);
    setCardDraft({ id: null, form: emptyCardForm() });
  }

  function startEditCard(card: MemberCard) {
    setRemovingCardId(null);
    setTierError(null);
    setDatesError(null);
    setAmountError(null);
    setFeeError(null);
    setCardDraft({ id: card.id, form: cardFormFrom(card) });
  }

  function updateCardDraft(patch: Partial<CardForm>) {
    setTierError(null);
    setDatesError(null);
    setAmountError(null);
    setFeeError(null);
    setCardDraft((current) => (current ? { ...current, form: { ...current.form, ...patch } } : current));
  }

  async function saveCard() {
    if (!cardDraft) return;

    const fields = cardFieldErrorsOf(cardDraft.form);
    const amount = readCents(cardDraft.form.amount, "Importo");
    const fee = readCents(cardDraft.form.fee, "Mora");
    setTierError(fields.tier);
    setDatesError(fields.dates);
    setAmountError(amount.error);
    setFeeError(fee.error);
    if (fields.tier || fields.dates || amount.error || fee.error) return;

    const payload: CardInput = {
      type: cardDraft.form.type,
      tier: cardDraft.form.type === "ama" ? cardDraft.form.tier || null : null,
      cardNumber: cardDraft.form.cardNumber.trim() || null,
      issuedOn: cardDraft.form.issuedOn || null,
      expiresOn: cardDraft.form.expiresOn || null,
      amountCents: amount.cents,
      feeCents: fee.cents,
    };

    setSaving(true);
    try {
      const { member: saved } = cardDraft.id
        ? await api.updateCard(member.id, cardDraft.id, payload)
        : await api.addCard(member.id, payload);
      onSaved(saved);
      setCardDraft(null);
      // A created card advanced the numerator: the next quick fill must see it.
      void loadNumerators();
      toast.success(cardDraft.id ? "Tessera aggiornata." : "Tessera aggiunta.");
    } catch (error) {
      toast.error(messageOf(error));
    } finally {
      setSaving(false);
    }
  }

  /** Fills the number with the numerator's next value; creating the card consumes it. */
  async function fillNextNumber() {
    if (!cardDraft) return;
    setFillingNumber(true);
    try {
      const { nextNumber } = await api.nextCardNumber(cardDraft.form.type);
      if (nextNumber === null) {
        toast.error("Nessun numeratore attivo per questo tipo di tessera.");
        await loadNumerators();
        return;
      }
      updateCardDraft({ cardNumber: String(nextNumber) });
    } catch (error) {
      toast.error(messageOf(error));
    } finally {
      setFillingNumber(false);
    }
  }

  async function removeCard(card: MemberCard) {
    setSaving(true);
    try {
      const { member: saved } = await api.deleteCard(member.id, card.id);
      onSaved(saved);
      setRemovingCardId(null);
      toast.success("Tessera rimossa.");
    } catch (error) {
      toast.error(messageOf(error));
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="grid gap-3 rounded-xl border bg-muted/30 p-3 sm:col-span-2 sm:p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-sm font-medium">Tessere</p>
          <p className="text-xs text-muted-foreground">
            Lo storico resta: i rinnovi si aggiungono, non sostituiscono.
          </p>
        </div>
        {!cardDraft && (
          <Button type="button" variant="outline" size="sm" onClick={startAddCard}>
            <Plus className="size-4" /> Aggiungi tessera
          </Button>
        )}
      </div>

      {member.cards.length === 0 && !cardDraft ? (
        <Empty className="p-4 md:p-6">
          <EmptyHeader>
            <EmptyTitle className="text-sm">Nessuna tessera registrata.</EmptyTitle>
          </EmptyHeader>
        </Empty>
      ) : (
        <ul className="grid gap-2">
          {member.cards.map((card) => (
            <li key={card.id} className="rounded-lg border bg-card p-3">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-sm font-medium">{CARD_TYPE_LABELS[card.type]}</p>
                    {card.tier && (
                      <Badge variant="secondary" className="font-normal">
                        {CARD_TIER_LABELS[card.tier]}
                      </Badge>
                    )}
                  </div>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    {[
                      card.cardNumber ? `N. ${card.cardNumber}` : null,
                      `scade il ${formatDay(card.expiresOn)}`,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    {[
                      card.amountCents !== null ? `Importo ${formatEuro(card.amountCents)}` : null,
                      card.feeCents !== null ? `Mora ${formatEuro(card.feeCents)}` : null,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                </div>
                <div className="flex shrink-0 items-center">
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label={`Modifica tessera ${CARD_TYPE_LABELS[card.type]}`}
                    onClick={() => startEditCard(card)}
                  >
                    <Pencil className="size-4" />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label={`Rimuovi tessera ${CARD_TYPE_LABELS[card.type]}`}
                    className="text-muted-foreground hover:text-destructive"
                    onClick={() => {
                      setCardDraft(null);
                      setRemovingCardId(card.id);
                    }}
                  >
                    <Trash2 className="size-4" />
                  </Button>
                </div>
              </div>

              <AlertDialog
                open={removingCardId === card.id}
                onOpenChange={(open) => setRemovingCardId(open ? card.id : null)}
              >
                <AlertDialogContent>
                  <AlertDialogHeader>
                    <AlertDialogTitle>Rimuovere questa tessera?</AlertDialogTitle>
                    <AlertDialogDescription>
                      {`${CARD_TYPE_LABELS[card.type]}${
                        card.cardNumber ? ` N. ${card.cardNumber}` : ""
                      } sparisce dallo storico dell'associato. Nel registro resta la traccia dell'operazione.`}
                    </AlertDialogDescription>
                  </AlertDialogHeader>
                  <AlertDialogFooter>
                    <AlertDialogCancel disabled={saving}>Annulla</AlertDialogCancel>
                    <AlertDialogAction
                      variant="destructive"
                      disabled={saving}
                      onClick={(event) => {
                        event.preventDefault();
                        void removeCard(card);
                      }}
                    >
                      {saving && <Spinner />} Rimuovi
                    </AlertDialogAction>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>
            </li>
          ))}
        </ul>
      )}

      {cardDraft && (
        <MemberCardForm
          draft={cardDraft}
          onChange={updateCardDraft}
          onCancel={() => setCardDraft(null)}
          onSave={() => void saveCard()}
          saving={saving}
          tierError={tierError}
          datesError={datesError}
          amountError={amountError}
          feeError={feeError}
          showNumerator={hasActiveNumerator(cardDraft.form.type)}
          fillingNumber={fillingNumber}
          onFillNextNumber={() => void fillNextNumber()}
        />
      )}
    </section>
  );
}
