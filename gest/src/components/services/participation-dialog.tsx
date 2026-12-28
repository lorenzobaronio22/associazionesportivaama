import { CircleAlert } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Spinner } from "@/components/ui/spinner";
import { api, type ParticipationView } from "@/lib/api";
import { messageOf, readCents } from "@/lib/format";
import {
  CONTRIBUTION_KINDS,
  CONTRIBUTION_KIND_LABELS,
  VAT_REGIMES,
  VAT_REGIME_LABELS,
  VAT_UNDETERMINED_LABEL,
  type ContributionKind,
  type VatRegime,
} from "@/lib/catalog-fields";
import { participationFormFrom, type ParticipationForm } from "@/lib/service-form";

export interface ParticipationDialogProps {
  /** The registration being edited; `null` keeps the dialog closed. */
  participation: ParticipationView | null;
  onClose: () => void;
  /** Reloads the roster after every successful call. */
  onSaved: () => Promise<void>;
}

/**
 * One registration: its contribution, its notes, and the VAT regime, which is
 * either recomputed from the register or frozen with a reason.
 */
export function ParticipationDialog({
  participation,
  onClose,
  onSaved,
}: ParticipationDialogProps) {
  return (
    <Dialog open={participation !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Iscrizione — {participation?.member.name}</DialogTitle>
          <DialogDescription>
            Cambiare la contribuzione ricalcola il regime IVA e sostituisce una forzatura
            precedente.
          </DialogDescription>
        </DialogHeader>
        {participation && (
          <ParticipationFields
            initial={participationFormFrom(participation)}
            onClose={onClose}
            onSaved={onSaved}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

function ParticipationFields({
  initial,
  onClose,
  onSaved,
}: {
  initial: ParticipationForm;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const [form, setForm] = useState<ParticipationForm>(initial);
  const [amountError, setAmountError] = useState<string | null>(null);
  const [vatError, setVatError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function save() {
    const amount = readCents(form.amount, "Importo");
    setAmountError(amount.error);
    if (amount.error) return;

    setBusy(true);
    try {
      await api.updateParticipation(form.id, {
        contributionKind: form.kind,
        amountCents: amount.cents,
        notes: form.notes.trim() || null,
      });
      toast.success("Iscrizione aggiornata.");
      await onSaved();
    } catch (error) {
      toast.error(messageOf(error));
    } finally {
      setBusy(false);
    }
  }

  async function decideVat(recompute: boolean) {
    if (!recompute && !form.vatRegime) {
      setVatError("Scegli il regime IVA da applicare.");
      return;
    }

    setBusy(true);
    try {
      await api.decideParticipationVat(
        form.id,
        recompute
          ? {}
          : {
              vatRegime: form.vatRegime as VatRegime,
              vatNote: form.vatNote.trim() || null,
            },
      );
      toast.success(recompute ? "Regime IVA ricalcolato." : "Regime IVA applicato.");
      await onSaved();
    } catch (error) {
      toast.error(messageOf(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <FieldGroup className="grid gap-3">
        {form.cancelled && (
          <Alert variant="destructive">
            <CircleAlert className="size-4" />
            <AlertTitle>Iscrizione annullata</AlertTitle>
            <AlertDescription>Ripristinala prima di modificarla.</AlertDescription>
          </Alert>
        )}
        <Field>
          <FieldLabel htmlFor="participation-kind">Contribuzione</FieldLabel>
          <NativeSelect
            id="participation-kind"
            value={form.kind}
            disabled={form.cancelled}
            onChange={(event) =>
              setForm({ ...form, kind: event.target.value as ContributionKind })
            }
          >
            {CONTRIBUTION_KINDS.map((kind) => (
              <option key={kind} value={kind}>
                {CONTRIBUTION_KIND_LABELS[kind]}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <Field data-invalid={amountError ? true : undefined}>
          <FieldLabel htmlFor="participation-amount">Importo (€)</FieldLabel>
          <Input
            id="participation-amount"
            inputMode="decimal"
            disabled={form.cancelled}
            aria-invalid={amountError ? true : undefined}
            aria-describedby={amountError ? "participation-amount-error" : undefined}
            value={form.amount}
            onChange={(event) => {
              setAmountError(null);
              setForm({ ...form, amount: event.target.value });
            }}
          />
          {amountError ? (
            <FieldError id="participation-amount-error">{amountError}</FieldError>
          ) : (
            <FieldDescription>Vuoto = non ancora deciso</FieldDescription>
          )}
        </Field>
        <Field>
          <FieldLabel htmlFor="participation-notes">Note</FieldLabel>
          <Input
            id="participation-notes"
            maxLength={500}
            disabled={form.cancelled}
            value={form.notes}
            onChange={(event) => setForm({ ...form, notes: event.target.value })}
          />
        </Field>

        <div className="grid gap-3 rounded-lg border bg-muted/30 p-3">
          <div>
            <p className="text-sm font-medium">Regime IVA</p>
            <p className="text-xs text-muted-foreground">
              {form.basis ?? VAT_UNDETERMINED_LABEL}
            </p>
          </div>
          <Field data-invalid={vatError ? true : undefined}>
            <FieldLabel htmlFor="participation-vat">Forza il regime</FieldLabel>
            <NativeSelect
              id="participation-vat"
              value={form.vatRegime}
              disabled={form.cancelled}
              aria-invalid={vatError ? true : undefined}
              aria-describedby={vatError ? "participation-vat-error" : undefined}
              onChange={(event) => {
                setVatError(null);
                setForm({ ...form, vatRegime: event.target.value as VatRegime | "" });
              }}
            >
              <option value="">Nessuna forzatura</option>
              {VAT_REGIMES.map((regime) => (
                <option key={regime} value={regime}>
                  {VAT_REGIME_LABELS[regime]}
                </option>
              ))}
            </NativeSelect>
            {vatError ? (
              <FieldError id="participation-vat-error">{vatError}</FieldError>
            ) : (
              <FieldDescription>Il motivo è obbligatorio e registrato</FieldDescription>
            )}
          </Field>
          <Field>
            <FieldLabel htmlFor="participation-vat-note">Motivo</FieldLabel>
            <Input
              id="participation-vat-note"
              maxLength={200}
              disabled={form.cancelled}
              value={form.vatNote}
              onChange={(event) => setForm({ ...form, vatNote: event.target.value })}
              placeholder="Accordo con il commercialista, attività commerciale…"
            />
          </Field>
          {/* On a phone the two labels do not fit on one line, so each takes a
              full row, the primary action first, as in the dialog footer. */}
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:flex-wrap sm:justify-end">
            <Button
              variant="outline"
              size="sm"
              disabled={busy || form.cancelled}
              onClick={() => void decideVat(true)}
            >
              Ricalcola dal registro
            </Button>
            <Button
              size="sm"
              disabled={busy || form.cancelled}
              onClick={() => void decideVat(false)}
            >
              Applica regime
            </Button>
          </div>
        </div>
      </FieldGroup>

      <DialogFooter>
        <Button variant="ghost" onClick={onClose}>
          Annulla
        </Button>
        <Button onClick={() => void save()} disabled={busy || form.cancelled}>
          {busy && <Spinner />} Salva
        </Button>
      </DialogFooter>
    </>
  );
}
