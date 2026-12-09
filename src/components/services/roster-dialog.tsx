import { Plus } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";

import { ParticipationDialog } from "@/components/services/participation-dialog";
import { ParticipationList } from "@/components/services/participation-list";
import { Button } from "@/components/ui/button";
import { Combobox } from "@/components/ui/combobox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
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
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  api,
  type EditionView,
  type Member,
  type ParticipationView,
} from "@/lib/api";
import { formatDay, messageOf, readCents } from "@/lib/format";
import {
  CONTRIBUTION_KINDS,
  CONTRIBUTION_KIND_LABELS,
  type ContributionKind,
} from "@/lib/catalog-fields";
import { emptyEnrol, type EnrolForm } from "@/lib/service-form";

export interface RosterDialogProps {
  /** The edition whose roster is open; `null` keeps the dialog closed. */
  edition: EditionView | null;
  /** The member list, loaded once per page visit and shared by every roster. */
  loadMembers: () => Promise<Member[]>;
  onClose: () => void;
}

/**
 * One edition's registrations: the roster, the enrol form, and the editor for a
 * single registration. Everything here is scoped to the open edition, so the
 * page keeps only the edition itself.
 */
export function RosterDialog({ edition, loadMembers, onClose }: RosterDialogProps) {
  return (
    <Dialog open={edition !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>Iscritti — {edition?.service.name}</DialogTitle>
          <DialogDescription>
            {edition
              ? [formatDay(edition.startsOn), edition.location].filter(Boolean).join(" · ")
              : ""}
          </DialogDescription>
        </DialogHeader>
        {edition && <RosterBody edition={edition} loadMembers={loadMembers} />}
      </DialogContent>
    </Dialog>
  );
}

function RosterBody({
  edition,
  loadMembers,
}: {
  edition: EditionView;
  loadMembers: () => Promise<Member[]>;
}) {
  const [members, setMembers] = useState<Member[]>([]);
  const [participations, setParticipations] = useState<ParticipationView[]>([]);
  const [loading, setLoading] = useState(true);
  const [enrol, setEnrol] = useState<EnrolForm>(emptyEnrol());
  const [memberError, setMemberError] = useState<string | null>(null);
  const [amountError, setAmountError] = useState<string | null>(null);
  const [editing, setEditing] = useState<ParticipationView | null>(null);
  const [tab, setTab] = useState<"iscritti" | "iscrivi">("iscritti");
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(async () => {
    const { participations: list } = await api.listEditionParticipations(edition.id);
    setParticipations(list);
  }, [edition.id]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    Promise.all([api.listEditionParticipations(edition.id), loadMembers()])
      .then(([list, memberList]) => {
        if (!active) return;
        setParticipations(list.participations);
        setMembers(memberList);
        const firstActive = memberList.find((member) => !member.deletedAt)?.id ?? "";
        setEnrol((current) =>
          current.memberId ? current : { ...current, memberId: firstActive },
        );
      })
      .catch((error: unknown) => {
        if (active) toast.error(messageOf(error));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [edition.id, loadMembers]);

  async function addParticipation() {
    const amount = readCents(enrol.amount, "Importo");
    const missingMember = enrol.memberId ? null : "Scegli l'associato da iscrivere.";
    setMemberError(missingMember);
    setAmountError(amount.error);
    if (missingMember || amount.error) return;

    setBusy(true);
    try {
      await api.addParticipation(edition.id, {
        memberId: enrol.memberId,
        contributionKind: enrol.kind,
        amountCents: amount.cents,
        notes: enrol.notes.trim() || null,
      });
      toast.success("Associato iscritto.");
      setEnrol(emptyEnrol());
      await refresh();
      setTab("iscritti");
    } catch (error) {
      toast.error(messageOf(error));
    } finally {
      setBusy(false);
    }
  }

  async function toggleCancelled(participation: ParticipationView) {
    try {
      await api.updateParticipation(participation.id, { cancelled: !participation.cancelledAt });
      toast.success(
        participation.cancelledAt ? "Iscrizione ripristinata." : "Iscrizione annullata.",
      );
      await refresh();
    } catch (error) {
      toast.error(messageOf(error));
    }
  }

  return (
    <>
      <Tabs
        value={tab}
        onValueChange={(value) => setTab(value as "iscritti" | "iscrivi")}
        className="gap-4"
      >
        <TabsList className="w-full sm:w-auto">
          <TabsTrigger value="iscritti">
            Iscritti{participations.length > 0 ? ` (${participations.length})` : ""}
          </TabsTrigger>
          <TabsTrigger value="iscrivi">Iscrivi</TabsTrigger>
        </TabsList>

        <TabsContent value="iscrivi">
          <FieldGroup className="grid gap-3 rounded-xl border bg-muted/30 p-3 sm:grid-cols-2">
            <Field className="sm:col-span-2" data-invalid={memberError ? true : undefined}>
              <FieldLabel htmlFor="enrol-member">Associato</FieldLabel>
              <Combobox
                id="enrol-member"
                options={members
                  .filter((member) => !member.deletedAt)
                  .map((member) => ({ value: member.id, label: member.name }))}
                value={enrol.memberId}
                onValueChange={(memberId) => {
                  setMemberError(null);
                  setEnrol({ ...enrol, memberId });
                }}
                placeholder="Scegli…"
                searchPlaceholder="Cerca per nome…"
                emptyText="Nessun associato trovato."
                aria-invalid={memberError ? true : undefined}
                aria-describedby={memberError ? "enrol-member-error" : undefined}
              />
              {memberError && <FieldError id="enrol-member-error">{memberError}</FieldError>}
            </Field>
            <Field>
              <FieldLabel htmlFor="enrol-kind">Contribuzione</FieldLabel>
              <NativeSelect
                id="enrol-kind"
                value={enrol.kind}
                onChange={(event) =>
                  setEnrol({ ...enrol, kind: event.target.value as ContributionKind })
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
              <FieldLabel htmlFor="enrol-amount">Importo (€)</FieldLabel>
              <Input
                id="enrol-amount"
                inputMode="decimal"
                aria-invalid={amountError ? true : undefined}
                aria-describedby={amountError ? "enrol-amount-error" : undefined}
                value={enrol.amount}
                onChange={(event) => {
                  setAmountError(null);
                  setEnrol({ ...enrol, amount: event.target.value });
                }}
                placeholder="45,00"
              />
              {amountError ? (
                <FieldError id="enrol-amount-error">{amountError}</FieldError>
              ) : (
                <FieldDescription>Vuoto se non ancora deciso</FieldDescription>
              )}
            </Field>
            <Field className="sm:col-span-2">
              <FieldLabel htmlFor="enrol-notes">Note</FieldLabel>
              <Input
                id="enrol-notes"
                maxLength={500}
                value={enrol.notes}
                onChange={(event) => setEnrol({ ...enrol, notes: event.target.value })}
              />
            </Field>
            <div className="flex justify-end sm:col-span-2">
              <Button onClick={() => void addParticipation()} disabled={busy}>
                {busy ? <Spinner /> : <Plus className="size-4" />}
                Iscrivi
              </Button>
            </div>
          </FieldGroup>
        </TabsContent>

        <TabsContent value="iscritti">
          <ParticipationList
            participations={participations}
            loading={loading}
            onEdit={setEditing}
            onToggle={(participation) => void toggleCancelled(participation)}
          />
        </TabsContent>
      </Tabs>

      <ParticipationDialog
        participation={editing}
        onClose={() => setEditing(null)}
        onSaved={async () => {
          setEditing(null);
          await refresh();
        }}
      />
    </>
  );
}
