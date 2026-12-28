import { useState } from "react";
import { toast } from "sonner";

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
import { Textarea } from "@/components/ui/textarea";
import { api, type EditionInput } from "@/lib/api";
import { ISSUERS, ISSUER_LABELS, type Issuer } from "@/lib/catalog-fields";
import { normalizeEditionStart } from "@/lib/catalog-rules";
import { messageOf, readCents, ruleMessage } from "@/lib/format";
import type { EditionForm } from "@/lib/service-form";

export interface EditionDialogProps {
  /** The form to open with; `null` keeps the dialog closed. */
  draft: EditionForm | null;
  onClose: () => void;
  onSaved: () => Promise<void>;
}

/** One dated edition of a service; the price error stays under its own input. */
export function EditionDialog({ draft, onClose, onSaved }: EditionDialogProps) {
  return (
    <Dialog open={draft !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{draft?.id ? "Modifica edizione" : "Nuova edizione"}</DialogTitle>
          <DialogDescription>
            Il primo giorno è anche la data con cui si calcola il regime IVA delle iscrizioni.
          </DialogDescription>
        </DialogHeader>
        {draft && <EditionFields initial={draft} onClose={onClose} onSaved={onSaved} />}
      </DialogContent>
    </Dialog>
  );
}

function EditionFields({
  initial,
  onClose,
  onSaved,
}: {
  initial: EditionForm;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const [form, setForm] = useState<EditionForm>(initial);
  const [startError, setStartError] = useState<string | null>(null);
  const [priceError, setPriceError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function save() {
    const startProblem = ruleMessage(() => normalizeEditionStart(form.startsOn));
    const price = readCents(form.price, "Prezzo");
    setStartError(startProblem);
    setPriceError(price.error);
    if (startProblem || price.error) return;

    setBusy(true);
    try {
      const payload: EditionInput = {
        serviceId: form.serviceId,
        title: form.title.trim() || null,
        startsOn: form.startsOn,
        endsOn: form.endsOn || null,
        location: form.location.trim() || null,
        issuer: form.issuer || null,
        priceCents: price.cents,
        notes: form.notes.trim() || null,
      };
      if (form.id) await api.updateEdition(form.id, payload);
      else await api.createEdition(payload);
      toast.success(form.id ? "Edizione aggiornata." : "Edizione creata.");
      await onSaved();
    } catch (error) {
      toast.error(messageOf(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <FieldGroup className="grid gap-3 sm:grid-cols-2">
        <Field className="sm:col-span-2">
          <FieldLabel htmlFor="edition-title">Titolo</FieldLabel>
          <Input
            id="edition-title"
            maxLength={80}
            value={form.title}
            onChange={(event) => setForm({ ...form, title: event.target.value })}
            placeholder="Retreat di primavera"
          />
          <FieldDescription>Facoltativo: compare accanto alla data.</FieldDescription>
        </Field>
        <Field data-invalid={startError ? true : undefined}>
          <FieldLabel htmlFor="edition-start">Primo giorno</FieldLabel>
          <Input
            id="edition-start"
            type="date"
            aria-invalid={startError ? true : undefined}
            aria-describedby={startError ? "edition-start-error" : undefined}
            value={form.startsOn}
            onChange={(event) => {
              setStartError(null);
              setForm({ ...form, startsOn: event.target.value });
            }}
          />
          {startError && <FieldError id="edition-start-error">{startError}</FieldError>}
        </Field>
        <Field>
          <FieldLabel htmlFor="edition-end">Ultimo giorno</FieldLabel>
          <Input
            id="edition-end"
            type="date"
            value={form.endsOn}
            onChange={(event) => setForm({ ...form, endsOn: event.target.value })}
          />
          <FieldDescription>Vuoto se dura un giorno</FieldDescription>
        </Field>
        <Field className="sm:col-span-2">
          <FieldLabel htmlFor="edition-location">Luogo</FieldLabel>
          <Input
            id="edition-location"
            maxLength={80}
            value={form.location}
            onChange={(event) => setForm({ ...form, location: event.target.value })}
            placeholder="Lago di Monate"
          />
        </Field>
        <Field>
          <FieldLabel htmlFor="edition-issuer">Ente di inquadramento</FieldLabel>
          <NativeSelect
            id="edition-issuer"
            value={form.issuer}
            onChange={(event) => setForm({ ...form, issuer: event.target.value as Issuer | "" })}
          >
            <option value="">Nessuno</option>
            {ISSUERS.map((issuer) => (
              <option key={issuer} value={issuer}>
                {ISSUER_LABELS[issuer]}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <Field data-invalid={priceError ? true : undefined}>
          <FieldLabel htmlFor="edition-price">Prezzo proposto (€)</FieldLabel>
          <Input
            id="edition-price"
            inputMode="decimal"
            aria-invalid={priceError ? true : undefined}
            aria-describedby={priceError ? "edition-price-error" : undefined}
            value={form.price}
            onChange={(event) => {
              setPriceError(null);
              setForm({ ...form, price: event.target.value });
            }}
            placeholder="45,00"
          />
          {priceError ? (
            <FieldError id="edition-price-error">{priceError}</FieldError>
          ) : (
            <FieldDescription>L&apos;importo effettivo va sull&apos;iscrizione</FieldDescription>
          )}
        </Field>
        <Field className="sm:col-span-2">
          <FieldLabel htmlFor="edition-notes">Note</FieldLabel>
          <Textarea
            id="edition-notes"
            rows={2}
            maxLength={500}
            value={form.notes}
            onChange={(event) => setForm({ ...form, notes: event.target.value })}
          />
        </Field>
      </FieldGroup>
      <DialogFooter>
        <Button variant="ghost" onClick={onClose}>
          Annulla
        </Button>
        <Button onClick={() => void save()} disabled={busy}>
          {busy && <Spinner />} Salva
        </Button>
      </DialogFooter>
    </>
  );
}
