import { Hash, Pencil, Plus, Trash2 } from "lucide-react";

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
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Spinner } from "@/components/ui/spinner";
import type { Member, MemberCard } from "@/lib/api";
import { formatDay, formatEuro } from "@/lib/format";
import {
  CARD_TIERS,
  CARD_TIER_LABELS,
  CARD_TYPES,
  CARD_TYPE_LABELS,
  type CardTier,
  type CardType,
} from "@/lib/member-fields";
import type { CardForm } from "@/lib/member-form";

export interface MemberCardsPanelProps {
  member: Member;
  cardDraft: { id: string | null; form: CardForm } | null;
  onStartAdd: () => void;
  onStartEdit: (card: MemberCard) => void;
  onChangeDraft: (patch: Partial<CardForm>) => void;
  onCancelDraft: () => void;
  onSave: () => void;
  onRemove: (card: MemberCard) => void;
  removingCardId: string | null;
  onRemovingChange: (id: string | null) => void;
  saving: boolean;
  amountError: string | null;
  feeError: string | null;
  hasActiveNumerator: (type: CardType) => boolean;
  fillingNumber: boolean;
  onFillNextNumber: () => void;
}

/** Card history plus the add/edit form for one member, inside the member dialog. */
export function MemberCardsPanel({
  member,
  cardDraft,
  onStartAdd,
  onStartEdit,
  onChangeDraft,
  onCancelDraft,
  onSave,
  onRemove,
  removingCardId,
  onRemovingChange,
  saving,
  amountError,
  feeError,
  hasActiveNumerator,
  fillingNumber,
  onFillNextNumber,
}: MemberCardsPanelProps) {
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
          <Button type="button" variant="outline" size="sm" onClick={onStartAdd}>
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
                    onClick={() => onStartEdit(card)}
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
                      onCancelDraft();
                      onRemovingChange(card.id);
                    }}
                  >
                    <Trash2 className="size-4" />
                  </Button>
                </div>
              </div>

              <AlertDialog
                open={removingCardId === card.id}
                onOpenChange={(open) => onRemovingChange(open ? card.id : null)}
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
                        onRemove(card);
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
        <FieldGroup className="grid gap-3 rounded-lg border bg-card p-3 sm:grid-cols-2">
          <Field className="sm:col-span-2">
            <FieldLabel htmlFor="card-type">Tipo</FieldLabel>
            <NativeSelect
              id="card-type"
              value={cardDraft.form.type}
              onChange={(event) => onChangeDraft({ type: event.target.value as CardType })}
            >
              {CARD_TYPES.map((value) => (
                <option key={value} value={value}>
                  {CARD_TYPE_LABELS[value]}
                </option>
              ))}
            </NativeSelect>
          </Field>

          {cardDraft.form.type === "ama" && (
            <Field>
              <FieldLabel htmlFor="card-tier">Livello</FieldLabel>
              <NativeSelect
                id="card-tier"
                value={cardDraft.form.tier}
                onChange={(event) => onChangeDraft({ tier: event.target.value as CardTier })}
              >
                <option value="">Scegli…</option>
                {CARD_TIERS.map((value) => (
                  <option key={value} value={value}>
                    {CARD_TIER_LABELS[value]}
                  </option>
                ))}
              </NativeSelect>
            </Field>
          )}

          <Field className="sm:col-span-2">
            <FieldLabel htmlFor="card-number">Numero tessera</FieldLabel>
            <div className="flex flex-wrap items-center gap-2">
              <Input
                id="card-number"
                maxLength={40}
                className="min-w-0 flex-1"
                value={cardDraft.form.cardNumber}
                onChange={(event) => onChangeDraft({ cardNumber: event.target.value })}
                placeholder="2262905"
              />
              {hasActiveNumerator(cardDraft.form.type) && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="shrink-0"
                  aria-label="Compila con il prossimo numero del numeratore"
                  title="Compila con il prossimo numero del numeratore"
                  disabled={fillingNumber}
                  onClick={onFillNextNumber}
                >
                  {fillingNumber ? <Spinner /> : <Hash className="size-4" />}
                  Prossimo numero
                </Button>
              )}
            </div>
            {hasActiveNumerator(cardDraft.form.type) && (
              <FieldDescription>
                Il numeratore assegna il prossimo numero e avanza con la creazione della tessera.
              </FieldDescription>
            )}
          </Field>

          <Field>
            <FieldLabel htmlFor="card-issued">Data di rilascio</FieldLabel>
            <Input
              id="card-issued"
              type="date"
              value={cardDraft.form.issuedOn}
              onChange={(event) => onChangeDraft({ issuedOn: event.target.value })}
            />
          </Field>

          <Field>
            <FieldLabel htmlFor="card-expires">Data di scadenza</FieldLabel>
            <Input
              id="card-expires"
              type="date"
              value={cardDraft.form.expiresOn}
              onChange={(event) => onChangeDraft({ expiresOn: event.target.value })}
            />
            <FieldDescription>Se vuota: 365 anni dal rilascio</FieldDescription>
          </Field>

          <Field data-invalid={amountError ? true : undefined}>
            <FieldLabel htmlFor="card-amount">Importo (€)</FieldLabel>
            <Input
              id="card-amount"
              inputMode="decimal"
              aria-invalid={amountError ? true : undefined}
              aria-describedby={amountError ? "card-amount-error" : undefined}
              value={cardDraft.form.amount}
              onChange={(event) => onChangeDraft({ amount: event.target.value })}
              placeholder="25,00"
            />
            {amountError && <FieldError id="card-amount-error">{amountError}</FieldError>}
          </Field>

          <Field data-invalid={feeError ? true : undefined}>
            <FieldLabel htmlFor="card-fee">Mora (€)</FieldLabel>
            <Input
              id="card-fee"
              inputMode="decimal"
              aria-invalid={feeError ? true : undefined}
              aria-describedby={feeError ? "card-fee-error" : undefined}
              value={cardDraft.form.fee}
              onChange={(event) => onChangeDraft({ fee: event.target.value })}
              placeholder="10,00"
            />
            {feeError ? (
              <FieldError id="card-fee-error">{feeError}</FieldError>
            ) : (
              <FieldDescription>Al massimo una per rinnovo</FieldDescription>
            )}
          </Field>

          <div className="flex flex-wrap justify-end gap-2 pt-1 sm:col-span-2">
            <Button type="button" variant="ghost" onClick={onCancelDraft}>
              Annulla
            </Button>
            <Button type="button" onClick={onSave} disabled={saving}>
              {saving && <Spinner />}
              {cardDraft.id ? "Aggiorna tessera" : "Salva tessera"}
            </Button>
          </div>
        </FieldGroup>
      )}
    </section>
  );
}
