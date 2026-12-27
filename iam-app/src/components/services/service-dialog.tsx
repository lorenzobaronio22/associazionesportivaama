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
import { Field, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { api, type ServiceInput } from "@/lib/api";
import {
  SERVICE_CATEGORIES,
  SERVICE_CATEGORY_LABELS,
  type ServiceCategory,
} from "@/lib/catalog-fields";
import { normalizeServiceName } from "@/lib/catalog-rules";
import { messageOf, ruleMessage } from "@/lib/format";
import type { ServiceForm } from "@/lib/service-form";

export interface ServiceDialogProps {
  /** The form to open with; `null` keeps the dialog closed. */
  draft: ServiceForm | null;
  onClose: () => void;
  /** Reloads the page's data after a save; the dialog closes itself first. */
  onSaved: () => Promise<void>;
}

/**
 * One catalogue entry. The dialog owns the edited copy and its busy flag, so
 * the page only decides which entry to open and reloads once on save.
 */
export function ServiceDialog({ draft, onClose, onSaved }: ServiceDialogProps) {
  return (
    <Dialog open={draft !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{draft?.id ? "Modifica servizio" : "Nuovo servizio"}</DialogTitle>
          <DialogDescription>
            Il prezzo e le date si mettono sull'edizione: qui c'è solo la voce di catalogo.
          </DialogDescription>
        </DialogHeader>
        {/* Mounted only while open, so a reopened dialog starts from its draft. */}
        {draft && <ServiceFields initial={draft} onClose={onClose} onSaved={onSaved} />}
      </DialogContent>
    </Dialog>
  );
}

function ServiceFields({
  initial,
  onClose,
  onSaved,
}: {
  initial: ServiceForm;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const [form, setForm] = useState<ServiceForm>(initial);
  const [nameError, setNameError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function save() {
    const nameProblem = ruleMessage(() => normalizeServiceName(form.name));
    setNameError(nameProblem);
    if (nameProblem) return;

    setBusy(true);
    try {
      const payload: ServiceInput = {
        name: form.name.trim(),
        category: form.category,
        description: form.description.trim() || null,
      };
      if (form.id) await api.updateService(form.id, payload);
      else await api.createService(payload);
      toast.success(form.id ? "Servizio aggiornato." : "Servizio creato.");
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
        <Field data-invalid={nameError ? true : undefined}>
          <FieldLabel htmlFor="service-name">Nome</FieldLabel>
          <Input
            id="service-name"
            autoFocus
            maxLength={80}
            aria-invalid={nameError ? true : undefined}
            aria-describedby={nameError ? "service-name-error" : undefined}
            value={form.name}
            onChange={(event) => {
              setNameError(null);
              setForm({ ...form, name: event.target.value });
            }}
            placeholder="Retreat sul Lago Maggiore"
          />
          {nameError && <FieldError id="service-name-error">{nameError}</FieldError>}
        </Field>
        <Field>
          <FieldLabel htmlFor="service-category">Categoria</FieldLabel>
          <NativeSelect
            id="service-category"
            value={form.category}
            onChange={(event) =>
              setForm({ ...form, category: event.target.value as ServiceCategory })
            }
          >
            {SERVICE_CATEGORIES.map((category) => (
              <option key={category} value={category}>
                {SERVICE_CATEGORY_LABELS[category]}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <Field>
          <FieldLabel htmlFor="service-description">Descrizione</FieldLabel>
          <Textarea
            id="service-description"
            rows={3}
            maxLength={500}
            value={form.description}
            onChange={(event) => setForm({ ...form, description: event.target.value })}
            placeholder="A chi è rivolto, cosa comprende…"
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
