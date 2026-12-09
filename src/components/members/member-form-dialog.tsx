import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";

import { MemberCardsPanel } from "@/components/members/member-cards-panel";
import { MemberFormFields } from "@/components/members/member-form-fields";
import { MemberServices } from "@/components/member-services";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { FieldGroup } from "@/components/ui/field";
import { Spinner } from "@/components/ui/spinner";
import { api, type CardInput, type CardNumerator, type Member, type MemberCard } from "@/lib/api";
import { messageOf, readCents } from "@/lib/format";
import type { CardType } from "@/lib/member-fields";
import {
  cardFormFrom,
  emptyCardForm,
  emptyForm,
  formFrom,
  nameErrorOf,
  toPayload,
  type CardForm,
  type MemberForm,
} from "@/lib/member-form";

export interface MemberFormDialogProps {
  open: boolean;
  /** The member being edited; null registers a new one. */
  member: Member | null;
  onOpenChange: (open: boolean) => void;
  /** The saved record, so the list can insert it or replace its row. */
  onSaved: (member: Member) => void;
}

/**
 * The member editor. It owns the form, the card draft and the numerator probe,
 * so the page only has to open it and hear about the saved record.
 */
export function MemberFormDialog({ open, member, onOpenChange, onSaved }: MemberFormDialogProps) {
  /** Kept in sync by card writes: the panel must see the record it just changed. */
  const [editing, setEditing] = useState<Member | null>(member);
  const [form, setForm] = useState<MemberForm>(emptyForm);
  const [saving, setSaving] = useState(false);
  /** Field-level validation: the message stays under the control, not in a toast. */
  const [nameError, setNameError] = useState<string | null>(null);

  const [cardDraft, setCardDraft] = useState<{ id: string | null; form: CardForm } | null>(null);
  const [removingCardId, setRemovingCardId] = useState<string | null>(null);
  const [savingCard, setSavingCard] = useState(false);
  const [amountError, setAmountError] = useState<string | null>(null);
  const [feeError, setFeeError] = useState<string | null>(null);
  /** Active numerators, so the card form only offers the number it can fill. */
  const [numerators, setNumerators] = useState<CardNumerator[]>([]);
  const [fillingNumber, setFillingNumber] = useState(false);

  /**
   * Opening starts a fresh session: the record's values, no stale draft or
   * error. Seeded during the render that opens the dialog (not in an effect),
   * so the first frame already shows this member, never the previous one.
   */
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setEditing(member);
      setForm(member ? formFrom(member) : emptyForm());
      setNameError(null);
      setCardDraft(null);
      setAmountError(null);
      setFeeError(null);
      setRemovingCardId(null);
    }
  }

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

  function hasActiveNumerator(type: CardType): boolean {
    return numerators.some((numerator) => numerator.cardType === type && !numerator.deletedAt);
  }

  function update<K extends keyof MemberForm>(key: K, value: MemberForm[K]) {
    setForm((current) => ({ ...current, [key]: value }));
  }

  async function save(event: React.FormEvent) {
    event.preventDefault();
    const nameError = nameErrorOf(form.name);
    if (nameError) {
      setNameError(nameError);
      return;
    }

    setSaving(true);
    try {
      const payload = toPayload(form);
      if (editing) {
        const { member: saved } = await api.updateMember(editing.id, payload);
        onSaved(saved);
        toast.success("Associato aggiornato.");
      } else {
        const { member: saved } = await api.createMember(payload);
        onSaved(saved);
        toast.success("Associato registrato.");
      }
      onOpenChange(false);
    } catch (error) {
      toast.error(messageOf(error));
    } finally {
      setSaving(false);
    }
  }

  function startAddCard() {
    setRemovingCardId(null);
    setAmountError(null);
    setFeeError(null);
    setCardDraft({ id: null, form: emptyCardForm() });
  }

  function startEditCard(card: MemberCard) {
    setRemovingCardId(null);
    setAmountError(null);
    setFeeError(null);
    setCardDraft({ id: card.id, form: cardFormFrom(card) });
  }

  function updateCardDraft(patch: Partial<CardForm>) {
    setAmountError(null);
    setFeeError(null);
    setCardDraft((current) => (current ? { ...current, form: { ...current.form, ...patch } } : current));
  }

  async function saveCard() {
    if (!editing || !cardDraft) return;

    const amount = readCents(cardDraft.form.amount, "Importo");
    const fee = readCents(cardDraft.form.fee, "Mora");
    setAmountError(amount.error);
    setFeeError(fee.error);
    if (amount.error || fee.error) return;

    const payload: CardInput = {
      type: cardDraft.form.type,
      tier: cardDraft.form.type === "ama" ? cardDraft.form.tier || null : null,
      cardNumber: cardDraft.form.cardNumber.trim() || null,
      issuedOn: cardDraft.form.issuedOn || null,
      expiresOn: cardDraft.form.expiresOn || null,
      amountCents: amount.cents,
      feeCents: fee.cents,
    };

    setSavingCard(true);
    try {
      const { member: saved } = cardDraft.id
        ? await api.updateCard(editing.id, cardDraft.id, payload)
        : await api.addCard(editing.id, payload);
      setEditing(saved);
      onSaved(saved);
      setCardDraft(null);
      // A created card advanced the numerator: the next quick fill must see it.
      void loadNumerators();
      toast.success(cardDraft.id ? "Tessera aggiornata." : "Tessera aggiunta.");
    } catch (error) {
      toast.error(messageOf(error));
    } finally {
      setSavingCard(false);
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
    if (!editing) return;
    setSavingCard(true);
    try {
      const { member: saved } = await api.deleteCard(editing.id, card.id);
      setEditing(saved);
      onSaved(saved);
      setRemovingCardId(null);
      toast.success("Tessera rimossa.");
    } catch (error) {
      toast.error(messageOf(error));
    } finally {
      setSavingCard(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl">
        <form onSubmit={save} className="grid gap-5">
          <DialogHeader>
            <DialogTitle>{editing ? "Modifica associato" : "Nuovo associato"}</DialogTitle>
            <DialogDescription>
              {editing
                ? "Aggiorna i dati dell'associato. Le tessere si salvano subito, il resto con Salva."
                : "Inserisci almeno il nome: gli altri dati si possono aggiungere in seguito."}
            </DialogDescription>
          </DialogHeader>

          <FieldGroup className="grid gap-4 sm:grid-cols-2">
            <MemberFormFields
              form={form}
              nameError={nameError}
              onChange={update}
              onNameChange={() => setNameError(null)}
            />

            {editing && (
              <MemberCardsPanel
                member={editing}
                cardDraft={cardDraft}
                onStartAdd={startAddCard}
                onStartEdit={startEditCard}
                onChangeDraft={updateCardDraft}
                onCancelDraft={() => setCardDraft(null)}
                onSave={() => void saveCard()}
                onRemove={(card) => void removeCard(card)}
                removingCardId={removingCardId}
                onRemovingChange={setRemovingCardId}
                saving={savingCard}
                amountError={amountError}
                feeError={feeError}
                hasActiveNumerator={hasActiveNumerator}
                fillingNumber={fillingNumber}
                onFillNextNumber={() => void fillNextNumber()}
              />
            )}

            {editing && <MemberServices memberId={editing.id} />}
          </FieldGroup>

          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
              Annulla
            </Button>
            <Button type="submit" disabled={saving}>
              {saving && <Spinner />}
              {editing ? "Salva" : "Registra"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
