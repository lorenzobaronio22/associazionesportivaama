import { useState } from "react";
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
import { api, type Member } from "@/lib/api";
import { messageOf } from "@/lib/format";
import {
  emailErrorOf,
  emptyForm,
  formFrom,
  nameErrorOf,
  toPayload,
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
 * The member editor: the register's own attributes, plus the card and service
 * panels. Each panel owns its draft and its calls; this dialog owns the record
 * they all read, so a card write updates the same member the form shows.
 */
export function MemberFormDialog({ open, member, onOpenChange, onSaved }: MemberFormDialogProps) {
  /** Kept in sync by card writes: the panel must see the record it just changed. */
  const [editing, setEditing] = useState<Member | null>(member);
  const [form, setForm] = useState<MemberForm>(emptyForm);
  const [saving, setSaving] = useState(false);
  /** Field-level validation: the message stays under the control, not in a toast. */
  const [nameError, setNameError] = useState<string | null>(null);
  const [emailError, setEmailError] = useState<string | null>(null);

  /**
   * Opening starts a fresh session: the record's values, no stale error. Seeded
   * during the render that opens the dialog (not in an effect), so the first
   * frame already shows this member, never the previous one. The card draft is
   * the panel's own state and starts fresh when it mounts below.
   */
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setEditing(member);
      setForm(member ? formFrom(member) : emptyForm());
      setNameError(null);
      setEmailError(null);
    }
  }

  /** Editing a field retires its error as soon as the person types. */
  function update<K extends keyof MemberForm>(key: K, value: MemberForm[K]) {
    if (key === "name") setNameError(null);
    if (key === "email") setEmailError(null);
    setForm((current) => ({ ...current, [key]: value }));
  }

  /** A card write returns the member: the dialog and the page both adopt it. */
  function cardSaved(saved: Member) {
    setEditing(saved);
    onSaved(saved);
  }

  async function save(event: React.FormEvent) {
    event.preventDefault();
    const nameError = nameErrorOf(form.name);
    const emailError = emailErrorOf(form.email);
    setNameError(nameError);
    setEmailError(emailError);
    if (nameError || emailError) return;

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

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl">
        <form onSubmit={save} noValidate className="grid gap-5">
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
              emailError={emailError}
              onChange={update}
            />

            {editing && <MemberCardsPanel member={editing} onSaved={cardSaved} />}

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
