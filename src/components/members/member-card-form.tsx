import { Hash } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Spinner } from "@/components/ui/spinner";
import {
  CARD_TIERS,
  CARD_TIER_LABELS,
  CARD_TYPES,
  CARD_TYPE_LABELS,
  type CardTier,
  type CardType,
} from "@/lib/member-fields";
import type { CardErrors, CardForm } from "@/lib/member-form";

export interface MemberCardFormProps {
  /** `id` is the card being corrected; null adds a new one to the history. */
  draft: { id: string | null; form: CardForm };
  onChange: (patch: Partial<CardForm>) => void;
  onCancel: () => void;
  onSave: () => void;
  saving: boolean;
  errors: CardErrors;
  /** Only a type with an active numerator can fill its next number. */
  showNumerator: boolean;
  fillingNumber: boolean;
  onFillNextNumber: () => void;
}

/** The card draft: one card's attributes, with each money error under its input. */
export function MemberCardForm({
  draft,
  onChange,
  onCancel,
  onSave,
  saving,
  errors,
  showNumerator,
  fillingNumber,
  onFillNextNumber,
}: MemberCardFormProps) {
  return (
    <FieldGroup className="grid gap-3 rounded-lg border bg-card p-3 sm:grid-cols-2">
      <Field className="sm:col-span-2">
        <FieldLabel htmlFor="card-type">Tipo</FieldLabel>
        <NativeSelect
          id="card-type"
          value={draft.form.type}
          onChange={(event) => onChange({ type: event.target.value as CardType })}
        >
          {CARD_TYPES.map((value) => (
            <option key={value} value={value}>
              {CARD_TYPE_LABELS[value]}
            </option>
          ))}
        </NativeSelect>
      </Field>

      {draft.form.type === "ama" && (
        <Field data-invalid={errors.tier ? true : undefined}>
          <FieldLabel htmlFor="card-tier">Livello</FieldLabel>
          <NativeSelect
            id="card-tier"
            value={draft.form.tier}
            aria-invalid={errors.tier ? true : undefined}
            aria-describedby={errors.tier ? "card-tier-error" : undefined}
            onChange={(event) => onChange({ tier: event.target.value as CardTier })}
          >
            <option value="">Scegli…</option>
            {CARD_TIERS.map((value) => (
              <option key={value} value={value}>
                {CARD_TIER_LABELS[value]}
              </option>
            ))}
          </NativeSelect>
          {errors.tier && <FieldError id="card-tier-error">{errors.tier}</FieldError>}
        </Field>
      )}

      <Field className="sm:col-span-2">
        <FieldLabel htmlFor="card-number">Numero tessera</FieldLabel>
        <div className="flex flex-wrap items-center gap-2">
          <Input
            id="card-number"
            maxLength={40}
            className="min-w-0 flex-1"
            value={draft.form.cardNumber}
            onChange={(event) => onChange({ cardNumber: event.target.value })}
            placeholder="2262905"
          />
          {showNumerator && (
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
        {showNumerator && (
          <FieldDescription>
            Il numeratore assegna il prossimo numero e avanza con la creazione della tessera.
          </FieldDescription>
        )}
      </Field>

      <Field data-invalid={errors.dates ? true : undefined}>
        <FieldLabel htmlFor="card-issued">Data di rilascio</FieldLabel>
        <Input
          id="card-issued"
          type="date"
          aria-invalid={errors.dates ? true : undefined}
          aria-describedby={errors.dates ? "card-dates-error" : undefined}
          value={draft.form.issuedOn}
          onChange={(event) => onChange({ issuedOn: event.target.value })}
        />
      </Field>

      <Field data-invalid={errors.dates ? true : undefined}>
        <FieldLabel htmlFor="card-expires">Data di scadenza</FieldLabel>
        <Input
          id="card-expires"
          type="date"
          aria-invalid={errors.dates ? true : undefined}
          aria-describedby={errors.dates ? "card-dates-error" : undefined}
          value={draft.form.expiresOn}
          onChange={(event) => onChange({ expiresOn: event.target.value })}
        />
        <FieldDescription>Se vuota: 365 anni dal rilascio</FieldDescription>
      </Field>
      {errors.dates && (
        <FieldError id="card-dates-error" className="sm:col-span-2">
          {errors.dates}
        </FieldError>
      )}

      <Field data-invalid={errors.amount ? true : undefined}>
        <FieldLabel htmlFor="card-amount">Importo (€)</FieldLabel>
        <Input
          id="card-amount"
          inputMode="decimal"
          aria-invalid={errors.amount ? true : undefined}
          aria-describedby={errors.amount ? "card-amount-error" : undefined}
          value={draft.form.amount}
          onChange={(event) => onChange({ amount: event.target.value })}
          placeholder="25,00"
        />
        {errors.amount && <FieldError id="card-amount-error">{errors.amount}</FieldError>}
      </Field>

      <Field data-invalid={errors.fee ? true : undefined}>
        <FieldLabel htmlFor="card-fee">Mora (€)</FieldLabel>
        <Input
          id="card-fee"
          inputMode="decimal"
          aria-invalid={errors.fee ? true : undefined}
          aria-describedby={errors.fee ? "card-fee-error" : undefined}
          value={draft.form.fee}
          onChange={(event) => onChange({ fee: event.target.value })}
          placeholder="10,00"
        />
        {errors.fee ? (
          <FieldError id="card-fee-error">{errors.fee}</FieldError>
        ) : (
          <FieldDescription>Al massimo una per rinnovo</FieldDescription>
        )}
      </Field>

      <div className="flex flex-wrap justify-end gap-2 pt-1 sm:col-span-2">
        <Button type="button" variant="ghost" onClick={onCancel}>
          Annulla
        </Button>
        <Button type="button" onClick={onSave} disabled={saving}>
          {saving && <Spinner />}
          {draft.id ? "Aggiorna tessera" : "Salva tessera"}
        </Button>
      </div>
    </FieldGroup>
  );
}
