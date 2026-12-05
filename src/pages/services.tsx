import { CalendarDays, CircleAlert, Pencil, Plus, RotateCcw, Trash2, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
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
import { Card, CardContent } from "@/components/ui/card";
import { Combobox } from "@/components/ui/combobox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Spinner } from "@/components/ui/spinner";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import {
  api,
  centsToInput,
  formatDay,
  formatEuro,
  messageOf,
  readCents,
  type EditionInput,
  type EditionView,
  type Member,
  type ParticipationView,
  type Service,
  type ServiceInput,
} from "@/lib/api";
import {
  CONTRIBUTION_KINDS,
  CONTRIBUTION_KIND_LABELS,
  ISSUERS,
  ISSUER_LABELS,
  SERVICE_CATEGORIES,
  SERVICE_CATEGORY_LABELS,
  VAT_REGIMES,
  VAT_REGIME_LABELS,
  VAT_UNDETERMINED_LABEL,
  vatRegimeLabel,
  type ContributionKind,
  type Issuer,
  type ServiceCategory,
  type VatRegime,
} from "@/lib/catalog-fields";

/** The regime is a frozen decision, so the badge carries its reason. */
function VatBadge({ regime, basis }: { regime: VatRegime | null; basis: string | null }) {
  const variant = regime === null ? "outline" : regime === "taxable" ? "destructive" : "secondary";
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Badge variant={variant} className="font-normal">
          {vatRegimeLabel(regime)}
        </Badge>
      </TooltipTrigger>
      <TooltipContent>{basis ?? VAT_UNDETERMINED_LABEL}</TooltipContent>
    </Tooltip>
  );
}

interface ServiceForm {
  id?: string;
  name: string;
  category: ServiceCategory;
  description: string;
}

function emptyServiceForm(): ServiceForm {
  return { name: "", category: "event", description: "" };
}

interface EditionForm {
  id?: string;
  serviceId: string;
  startsOn: string;
  endsOn: string;
  location: string;
  issuer: Issuer | "";
  price: string;
  notes: string;
}

function emptyEditionForm(serviceId: string): EditionForm {
  return { serviceId, startsOn: "", endsOn: "", location: "", issuer: "", price: "", notes: "" };
}

function editionFormFrom(edition: EditionView): EditionForm {
  return {
    id: edition.id,
    serviceId: edition.serviceId,
    startsOn: edition.startsOn,
    endsOn: edition.endsOn ?? "",
    location: edition.location ?? "",
    issuer: edition.issuer ?? "",
    price: centsToInput(edition.priceCents),
    notes: edition.notes ?? "",
  };
}

interface EnrolForm {
  memberId: string;
  kind: ContributionKind;
  amount: string;
  notes: string;
}

function emptyEnrol(): EnrolForm {
  return { memberId: "", kind: "standard", amount: "", notes: "" };
}

interface ParticipationForm {
  id: string;
  name: string;
  kind: ContributionKind;
  amount: string;
  notes: string;
  vatRegime: VatRegime | "";
  vatNote: string;
  basis: string | null;
  cancelled: boolean;
}

interface EditionTableProps {
  editions: EditionView[];
  emptyText: string;
  onRoster: (edition: EditionView) => void;
  onEdit: (edition: EditionView) => void;
  onDelete: (edition: EditionView) => void;
  onRestore: (edition: EditionView) => void;
}

/** One table for both tabs: an archived row only offers to come back. */
function EditionTable({ editions, emptyText, onRoster, onEdit, onDelete, onRestore }: EditionTableProps) {
  if (editions.length === 0) {
    return <p className="px-4 py-10 text-center text-sm text-muted-foreground">{emptyText}</p>;
  }

  return (
    <div className="overflow-x-auto">
      <Table>
        <TableHeader>
          <TableRow className="hover:bg-transparent">
            <TableHead className="pl-4">Data</TableHead>
            <TableHead>Luogo</TableHead>
            <TableHead>Ente</TableHead>
            <TableHead>Prezzo</TableHead>
            <TableHead className="pr-4 text-right">Azioni</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {editions.map((edition) => (
            <TableRow key={edition.id} className={edition.deletedAt ? "opacity-60" : undefined}>
              <TableCell className="pl-4 whitespace-nowrap">
                {formatDay(edition.startsOn)}
                {edition.endsOn && edition.endsOn !== edition.startsOn && (
                  <span className="text-muted-foreground">
                    {" – "}
                    {formatDay(edition.endsOn)}
                  </span>
                )}
                {edition.deletedAt && (
                  <Badge variant="outline" className="ml-2">
                    Archiviata
                  </Badge>
                )}
              </TableCell>
              <TableCell className="whitespace-normal">{edition.location || "—"}</TableCell>
              <TableCell>{edition.issuer ? ISSUER_LABELS[edition.issuer] : "—"}</TableCell>
              <TableCell>{formatEuro(edition.priceCents)}</TableCell>
              <TableCell className="pr-4">
                <div className="flex items-center justify-end gap-1">
                  {edition.deletedAt ? (
                    <Button
                      size="sm"
                      variant="outline"
                      aria-label={`Ripristina edizione del ${formatDay(edition.startsOn)}`}
                      onClick={() => onRestore(edition)}
                    >
                      <RotateCcw className="size-4" /> Ripristina
                    </Button>
                  ) : (
                    <>
                      <Button size="sm" variant="outline" onClick={() => onRoster(edition)}>
                        Iscritti
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label={`Modifica edizione del ${formatDay(edition.startsOn)}`}
                        onClick={() => onEdit(edition)}
                      >
                        <Pencil className="size-4" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label={`Elimina edizione del ${formatDay(edition.startsOn)}`}
                        className="text-muted-foreground hover:text-destructive"
                        onClick={() => onDelete(edition)}
                      >
                        <Trash2 className="size-4" />
                      </Button>
                    </>
                  )}
                </div>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

interface ParticipationListProps {
  participations: ParticipationView[];
  loading: boolean;
  onEdit: (participation: ParticipationView) => void;
  onToggle: (participation: ParticipationView) => void;
}

/** The roster of one edition: a cancelled row stays listed, muted. */
function ParticipationList({ participations, loading, onEdit, onToggle }: ParticipationListProps) {
  if (loading) {
    return (
      <p className="flex items-center gap-2 py-6 text-sm text-muted-foreground">
        <Spinner /> Caricamento…
      </p>
    );
  }

  if (participations.length === 0) {
    return (
      <Empty className="p-4 md:p-6">
        <EmptyHeader>
          <EmptyTitle className="text-sm">Nessun iscritto a questa edizione.</EmptyTitle>
        </EmptyHeader>
      </Empty>
    );
  }

  return (
    <ul className="grid gap-2">
      {participations.map((participation) => (
        <li
          key={participation.id}
          className={`rounded-lg border bg-card p-3 ${participation.cancelledAt ? "opacity-60" : ""}`}
        >
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <p className="text-sm font-medium break-words">{participation.member.name}</p>
                {participation.cancelledAt && <Badge variant="outline">Annullata</Badge>}
                <Badge variant="secondary" className="font-normal">
                  {CONTRIBUTION_KIND_LABELS[participation.contributionKind]}
                </Badge>
                <VatBadge regime={participation.vatRegime} basis={participation.vatBasis} />
              </div>
              <p className="mt-1 text-xs text-muted-foreground">
                {formatEuro(participation.amountCents)} ·{" "}
                {participation.vatBasis ?? VAT_UNDETERMINED_LABEL}
              </p>
            </div>
            <div className="flex shrink-0 items-center">
              <Button
                variant="ghost"
                size="icon"
                aria-label={`Modifica iscrizione di ${participation.member.name}`}
                onClick={() => onEdit(participation)}
              >
                <Pencil className="size-4" />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                aria-label={
                  participation.cancelledAt
                    ? `Ripristina iscrizione di ${participation.member.name}`
                    : `Annulla iscrizione di ${participation.member.name}`
                }
                className="text-muted-foreground hover:text-destructive"
                onClick={() => onToggle(participation)}
              >
                {participation.cancelledAt ? <RotateCcw className="size-4" /> : <X className="size-4" />}
              </Button>
            </div>
          </div>
        </li>
      ))}
    </ul>
  );
}

export default function ServicesPage() {
  const [services, setServices] = useState<Service[]>([]);
  const [editions, setEditions] = useState<EditionView[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const [serviceDraft, setServiceDraft] = useState<ServiceForm | null>(null);
  const [editionDraft, setEditionDraft] = useState<EditionForm | null>(null);
  /** Field-level validation: the message stays under the control, not in a toast. */
  const [editionPriceError, setEditionPriceError] = useState<string | null>(null);

  const [roster, setRoster] = useState<EditionView | null>(null);
  const [participations, setParticipations] = useState<ParticipationView[]>([]);
  const [rosterLoading, setRosterLoading] = useState(false);
  const [members, setMembers] = useState<Member[] | null>(null);
  const [enrol, setEnrol] = useState<EnrolForm>(emptyEnrol());
  const [enrolMemberError, setEnrolMemberError] = useState<string | null>(null);
  const [enrolAmountError, setEnrolAmountError] = useState<string | null>(null);
  const [participationForm, setParticipationForm] = useState<ParticipationForm | null>(null);
  const [participationAmountError, setParticipationAmountError] = useState<string | null>(null);
  const [participationVatError, setParticipationVatError] = useState<string | null>(null);
  const [deleteDraft, setDeleteDraft] = useState<{ edition: EditionView; active: number } | null>(
    null,
  );
  const [serviceToDelete, setServiceToDelete] = useState<Service | null>(null);
  const [detailTab, setDetailTab] = useState<"edizioni" | "archiviate">("edizioni");
  const [rosterTab, setRosterTab] = useState<"iscritti" | "iscrivi">("iscritti");

  const [busy, setBusy] = useState(false);

  const loadAll = useCallback(async () => {
    const [serviceList, editionList] = await Promise.all([
      api.listServices(),
      api.listEditions({ includeDeleted: true }),
    ]);
    setServices(serviceList.services);
    setEditions(editionList.editions);
    setSelectedId((current) =>
      current && serviceList.services.some((service) => service.id === current)
        ? current
        : (serviceList.services[0]?.id ?? null),
    );
  }, []);

  useEffect(() => {
    void loadAll()
      .catch((error: unknown) => toast.error(messageOf(error)))
      .finally(() => setLoading(false));
  }, [loadAll]);

  const selected = services.find((service) => service.id === selectedId) ?? null;
  const serviceEditions = useMemo(
    () => editions.filter((edition) => edition.serviceId === selectedId && !edition.deletedAt),
    [editions, selectedId],
  );
  const archivedEditions = useMemo(
    () => editions.filter((edition) => edition.serviceId === selectedId && edition.deletedAt),
    [editions, selectedId],
  );
  const sortedEditions = useMemo(
    () => [...serviceEditions].sort((a, b) => a.startsOn.localeCompare(b.startsOn)),
    [serviceEditions],
  );
  const sortedArchivedEditions = useMemo(
    () => [...archivedEditions].sort((a, b) => a.startsOn.localeCompare(b.startsOn)),
    [archivedEditions],
  );
  const editionCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const edition of editions) {
      if (edition.deletedAt) continue;
      counts.set(edition.serviceId, (counts.get(edition.serviceId) ?? 0) + 1);
    }
    return counts;
  }, [editions]);

  async function saveService() {
    if (!serviceDraft) return;
    setBusy(true);
    try {
      const payload: ServiceInput = {
        name: serviceDraft.name.trim(),
        category: serviceDraft.category,
        description: serviceDraft.description.trim() || null,
      };
      if (serviceDraft.id) await api.updateService(serviceDraft.id, payload);
      else await api.createService(payload);
      toast.success(serviceDraft.id ? "Servizio aggiornato." : "Servizio creato.");
      setServiceDraft(null);
      await loadAll();
    } catch (error) {
      toast.error(messageOf(error));
    } finally {
      setBusy(false);
    }
  }

  async function removeService() {
    if (!serviceToDelete) return;
    setBusy(true);
    try {
      await api.deleteService(serviceToDelete.id);
      toast.success("Servizio eliminato.");
      setServiceToDelete(null);
      setSelectedId(null);
      await loadAll();
    } catch (error) {
      toast.error(messageOf(error));
    } finally {
      setBusy(false);
    }
  }

  async function saveEdition() {
    if (!editionDraft) return;
    const price = readCents(editionDraft.price, "Prezzo");
    setEditionPriceError(price.error);
    if (price.error) return;

    setBusy(true);
    try {
      const payload: EditionInput = {
        serviceId: editionDraft.serviceId,
        startsOn: editionDraft.startsOn,
        endsOn: editionDraft.endsOn || null,
        location: editionDraft.location.trim() || null,
        issuer: editionDraft.issuer || null,
        priceCents: price.cents,
        notes: editionDraft.notes.trim() || null,
      };
      if (editionDraft.id) await api.updateEdition(editionDraft.id, payload);
      else await api.createEdition(payload);
      toast.success(editionDraft.id ? "Edizione aggiornata." : "Edizione creata.");
      setEditionDraft(null);
      await loadAll();
    } catch (error) {
      toast.error(messageOf(error));
    } finally {
      setBusy(false);
    }
  }

  /**
   * Deleting is an archive: without active registrations it happens directly,
   * with them the dialog is the only confirmation and it cancels them first.
   */
  async function removeEdition(edition: EditionView) {
    try {
      const { participations: list } = await api.listEditionParticipations(edition.id);
      const active = list.filter((participation) => !participation.cancelledAt).length;

      if (active === 0) {
        await api.deleteEdition(edition.id);
        toast.success("Edizione archiviata.");
        await loadAll();
        return;
      }

      setDeleteDraft({ edition, active });
    } catch (error) {
      toast.error(messageOf(error));
    }
  }

  async function confirmRemoveEdition() {
    if (!deleteDraft) return;
    setBusy(true);
    try {
      await api.deleteEdition(deleteDraft.edition.id, true);
      toast.success(
        deleteDraft.active === 1
          ? "Edizione archiviata: 1 iscrizione annullata."
          : `Edizione archiviata: ${deleteDraft.active} iscrizioni annullate.`,
      );
      if (roster?.id === deleteDraft.edition.id) setRoster(null);
      setDeleteDraft(null);
      await loadAll();
    } catch (error) {
      toast.error(messageOf(error));
    } finally {
      setBusy(false);
    }
  }

  async function restoreEdition(edition: EditionView) {
    try {
      await api.restoreEdition(edition.id);
      toast.success("Edizione ripristinata.");
      await loadAll();
    } catch (error) {
      toast.error(messageOf(error));
    }
  }

  function openNewEdition(serviceId: string) {
    setEditionPriceError(null);
    setEditionDraft(emptyEditionForm(serviceId));
  }

  function openEditionForm(edition: EditionView) {
    setEditionPriceError(null);
    setEditionDraft(editionFormFrom(edition));
  }

  const refreshRoster = useCallback(async (editionId: string) => {
    const result = await api.listEditionParticipations(editionId);
    setParticipations(result.participations);
  }, []);

  async function openRoster(edition: EditionView) {
    setRoster(edition);
    setRosterTab("iscritti");
    setEnrol(emptyEnrol());
    setEnrolMemberError(null);
    setEnrolAmountError(null);
    setRosterLoading(true);
    try {
      const [list, memberList] = await Promise.all([
        api.listEditionParticipations(edition.id),
        members ? Promise.resolve({ members }) : api.listMembers(),
      ]);
      setParticipations(list.participations);
      setMembers(memberList.members);
      const firstActive = memberList.members.find((member) => !member.deletedAt)?.id ?? "";
      setEnrol((current) => (current.memberId ? current : { ...current, memberId: firstActive }));
    } catch (error) {
      toast.error(messageOf(error));
    } finally {
      setRosterLoading(false);
    }
  }

  async function addParticipation() {
    if (!roster) return;
    const amount = readCents(enrol.amount, "Importo");
    const memberError = enrol.memberId ? null : "Scegli l'associato da iscrivere.";
    setEnrolMemberError(memberError);
    setEnrolAmountError(amount.error);
    if (memberError || amount.error) return;

    setBusy(true);
    try {
      await api.addParticipation(roster.id, {
        memberId: enrol.memberId,
        contributionKind: enrol.kind,
        amountCents: amount.cents,
        notes: enrol.notes.trim() || null,
      });
      toast.success("Associato iscritto.");
      setEnrol(emptyEnrol());
      await refreshRoster(roster.id);
      setRosterTab("iscritti");
    } catch (error) {
      toast.error(messageOf(error));
    } finally {
      setBusy(false);
    }
  }

  async function toggleCancelled(participation: ParticipationView) {
    try {
      await api.updateParticipation(participation.id, { cancelled: !participation.cancelledAt });
      toast.success(participation.cancelledAt ? "Iscrizione ripristinata." : "Iscrizione annullata.");
      if (roster) await refreshRoster(roster.id);
    } catch (error) {
      toast.error(messageOf(error));
    }
  }

  function openParticipation(participation: ParticipationView) {
    setParticipationAmountError(null);
    setParticipationVatError(null);
    setParticipationForm({
      id: participation.id,
      name: participation.member.name,
      kind: participation.contributionKind,
      amount: centsToInput(participation.amountCents),
      notes: participation.notes ?? "",
      vatRegime: "",
      vatNote: "",
      basis: participation.vatBasis,
      cancelled: Boolean(participation.cancelledAt),
    });
  }

  async function saveParticipation() {
    if (!participationForm) return;
    const amount = readCents(participationForm.amount, "Importo");
    setParticipationAmountError(amount.error);
    if (amount.error) return;

    setBusy(true);
    try {
      await api.updateParticipation(participationForm.id, {
        contributionKind: participationForm.kind,
        amountCents: amount.cents,
        notes: participationForm.notes.trim() || null,
      });
      toast.success("Iscrizione aggiornata.");
      setParticipationForm(null);
      if (roster) await refreshRoster(roster.id);
    } catch (error) {
      toast.error(messageOf(error));
    } finally {
      setBusy(false);
    }
  }

  async function decideVat(recompute: boolean) {
    if (!participationForm) return;
    if (!recompute && !participationForm.vatRegime) {
      setParticipationVatError("Scegli il regime IVA da applicare.");
      return;
    }

    setBusy(true);
    try {
      await api.decideParticipationVat(
        participationForm.id,
        recompute
          ? {}
          : {
              vatRegime: participationForm.vatRegime as VatRegime,
              vatNote: participationForm.vatNote.trim() || null,
            },
      );
      toast.success(recompute ? "Regime IVA ricalcolato." : "Regime IVA applicato.");
      setParticipationForm(null);
      if (roster) await refreshRoster(roster.id);
    } catch (error) {
      toast.error(messageOf(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid gap-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Servizi</h1>
          <p className="max-w-2xl text-sm text-muted-foreground">
            Catalogo, edizioni e iscritti. Il regime IVA si calcola dalle tessere valide alla data
            dell'edizione e resta congelato sulla singola iscrizione.
          </p>
        </div>
        <Button onClick={() => setServiceDraft(emptyServiceForm())}>
          <Plus className="size-4" /> Nuovo servizio
        </Button>
      </div>

      {loading ? (
        <div className="flex items-center justify-center gap-2 py-16 text-sm text-muted-foreground">
          <Spinner /> Caricamento…
        </div>
      ) : services.length === 0 ? (
        <Empty className="border bg-card">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <CalendarDays />
            </EmptyMedia>
            <EmptyTitle>Nessun servizio a catalogo</EmptyTitle>
            <EmptyDescription>
              Crea la prima voce (un evento, un retreat, una formazione) e poi le sue edizioni.
            </EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <Button size="sm" onClick={() => setServiceDraft(emptyServiceForm())}>
              <Plus className="size-4" /> Nuovo servizio
            </Button>
          </EmptyContent>
        </Empty>
      ) : (
        <div className="grid gap-6 lg:grid-cols-[20rem_1fr]">
          <ul className="grid content-start gap-2">
            {services.map((service) => {
              const active = service.id === selectedId;
              return (
                <li key={service.id}>
                  <button
                    type="button"
                    onClick={() => setSelectedId(service.id)}
                    className={`w-full rounded-xl border p-3 text-left transition-colors ${
                      active ? "border-primary/40 bg-accent" : "bg-card hover:bg-accent/50"
                    }`}
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium break-words">{service.name}</span>
                      <Badge variant="secondary" className="font-normal">
                        {SERVICE_CATEGORY_LABELS[service.category]}
                      </Badge>
                    </div>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      {editionCounts.get(service.id) === 1
                        ? "1 edizione"
                        : `${editionCounts.get(service.id) ?? 0} edizioni`}
                    </p>
                  </button>
                </li>
              );
            })}
          </ul>

          <div className="grid content-start gap-4">
            {selected && (
              <>
                <Card>
                  <CardContent className="flex flex-wrap items-start justify-between gap-3 p-4">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="text-lg font-semibold break-words">{selected.name}</h2>
                        <Badge variant="secondary" className="font-normal">
                          {SERVICE_CATEGORY_LABELS[selected.category]}
                        </Badge>
                      </div>
                      <p className="mt-1 text-sm text-muted-foreground">
                        {selected.description || "Nessuna descrizione."}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label={`Modifica ${selected.name}`}
                        onClick={() =>
                          setServiceDraft({
                            id: selected.id,
                            name: selected.name,
                            category: selected.category,
                            description: selected.description ?? "",
                          })
                        }
                      >
                        <Pencil className="size-4" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label={`Elimina ${selected.name}`}
                        className="text-muted-foreground hover:text-destructive"
                        onClick={() => setServiceToDelete(selected)}
                      >
                        <Trash2 className="size-4" />
                      </Button>
                    </div>
                  </CardContent>
                </Card>

                <Card className="gap-0 overflow-hidden py-0">
                  <Tabs
                    value={detailTab}
                    onValueChange={(value) => setDetailTab(value as "edizioni" | "archiviate")}
                    className="gap-0"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3">
                      <TabsList>
                        <TabsTrigger value="edizioni">Edizioni</TabsTrigger>
                        <TabsTrigger value="archiviate">
                          Archiviate{archivedEditions.length > 0 ? ` (${archivedEditions.length})` : ""}
                        </TabsTrigger>
                      </TabsList>
                      <Button size="sm" variant="outline" onClick={() => openNewEdition(selected.id)}>
                        <Plus className="size-4" /> Nuova edizione
                      </Button>
                    </div>
                    <CardContent className="px-0">
                      <TabsContent value="edizioni">
                        <EditionTable
                          editions={sortedEditions}
                          emptyText="Nessuna edizione: aggiungi quando e dove si tiene."
                          onRoster={(edition) => void openRoster(edition)}
                          onEdit={openEditionForm}
                          onDelete={(edition) => void removeEdition(edition)}
                          onRestore={(edition) => void restoreEdition(edition)}
                        />
                      </TabsContent>
                      <TabsContent value="archiviate">
                        <EditionTable
                          editions={sortedArchivedEditions}
                          emptyText="Nessuna edizione archiviata."
                          onRoster={(edition) => void openRoster(edition)}
                          onEdit={openEditionForm}
                          onDelete={(edition) => void removeEdition(edition)}
                          onRestore={(edition) => void restoreEdition(edition)}
                        />
                      </TabsContent>
                    </CardContent>
                  </Tabs>
                </Card>
              </>
            )}
          </div>
        </div>
      )}

      {/* Service form */}
      <Dialog open={serviceDraft !== null} onOpenChange={(open) => !open && setServiceDraft(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{serviceDraft?.id ? "Modifica servizio" : "Nuovo servizio"}</DialogTitle>
            <DialogDescription>
              Il prezzo e le date si mettono sull'edizione: qui c'è solo la voce di catalogo.
            </DialogDescription>
          </DialogHeader>
          {serviceDraft && (
            <FieldGroup className="grid gap-3">
              <Field>
                <FieldLabel htmlFor="service-name">Nome</FieldLabel>
                <Input
                  id="service-name"
                  autoFocus
                  maxLength={80}
                  value={serviceDraft.name}
                  onChange={(event) =>
                    setServiceDraft({ ...serviceDraft, name: event.target.value })
                  }
                  placeholder="Retreat sul Lago Maggiore"
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="service-category">Categoria</FieldLabel>
                <NativeSelect
                  id="service-category"
                  value={serviceDraft.category}
                  onChange={(event) =>
                    setServiceDraft({
                      ...serviceDraft,
                      category: event.target.value as ServiceCategory,
                    })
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
                  value={serviceDraft.description}
                  onChange={(event) =>
                    setServiceDraft({ ...serviceDraft, description: event.target.value })
                  }
                  placeholder="A chi è rivolto, cosa comprende…"
                />
              </Field>
            </FieldGroup>
          )}
          <DialogFooter>
            <Button variant="ghost" onClick={() => setServiceDraft(null)}>
              Annulla
            </Button>
            <Button onClick={() => void saveService()} disabled={busy}>
              {busy && <Spinner />} Salva
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Edition form */}
      <Dialog open={editionDraft !== null} onOpenChange={(open) => !open && setEditionDraft(null)}>
        <DialogContent className="sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>{editionDraft?.id ? "Modifica edizione" : "Nuova edizione"}</DialogTitle>
            <DialogDescription>
              Il primo giorno è anche la data con cui si calcola il regime IVA delle iscrizioni.
            </DialogDescription>
          </DialogHeader>
          {editionDraft && (
            <FieldGroup className="grid max-h-[60svh] gap-3 overflow-y-auto pr-1 sm:grid-cols-2">
              <Field>
                <FieldLabel htmlFor="edition-start">Primo giorno</FieldLabel>
                <Input
                  id="edition-start"
                  type="date"
                  value={editionDraft.startsOn}
                  onChange={(event) =>
                    setEditionDraft({ ...editionDraft, startsOn: event.target.value })
                  }
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="edition-end">Ultimo giorno</FieldLabel>
                <Input
                  id="edition-end"
                  type="date"
                  value={editionDraft.endsOn}
                  onChange={(event) =>
                    setEditionDraft({ ...editionDraft, endsOn: event.target.value })
                  }
                />
                <FieldDescription>Vuoto se dura un giorno</FieldDescription>
              </Field>
              <Field className="sm:col-span-2">
                <FieldLabel htmlFor="edition-location">Luogo</FieldLabel>
                <Input
                  id="edition-location"
                  maxLength={80}
                  value={editionDraft.location}
                  onChange={(event) =>
                    setEditionDraft({ ...editionDraft, location: event.target.value })
                  }
                  placeholder="Lago di Monate"
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="edition-issuer">Ente di inquadramento</FieldLabel>
                <NativeSelect
                  id="edition-issuer"
                  value={editionDraft.issuer}
                  onChange={(event) =>
                    setEditionDraft({ ...editionDraft, issuer: event.target.value as Issuer | "" })
                  }
                >
                  <option value="">Nessuno</option>
                  {ISSUERS.map((issuer) => (
                    <option key={issuer} value={issuer}>
                      {ISSUER_LABELS[issuer]}
                    </option>
                  ))}
                </NativeSelect>
              </Field>
              <Field data-invalid={editionPriceError ? true : undefined}>
                <FieldLabel htmlFor="edition-price">Prezzo proposto (€)</FieldLabel>
                <Input
                  id="edition-price"
                  inputMode="decimal"
                  aria-invalid={editionPriceError ? true : undefined}
                  aria-describedby={editionPriceError ? "edition-price-error" : undefined}
                  value={editionDraft.price}
                  onChange={(event) => {
                    setEditionPriceError(null);
                    setEditionDraft({ ...editionDraft, price: event.target.value });
                  }}
                  placeholder="45,00"
                />
                {editionPriceError ? (
                  <FieldError id="edition-price-error">{editionPriceError}</FieldError>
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
                  value={editionDraft.notes}
                  onChange={(event) =>
                    setEditionDraft({ ...editionDraft, notes: event.target.value })
                  }
                />
              </Field>
            </FieldGroup>
          )}
          <DialogFooter>
            <Button variant="ghost" onClick={() => setEditionDraft(null)}>
              Annulla
            </Button>
            <Button onClick={() => void saveEdition()} disabled={busy}>
              {busy && <Spinner />} Salva
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Roster */}
      <Dialog open={roster !== null} onOpenChange={(open) => !open && setRoster(null)}>
        <DialogContent className="sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle>Iscritti — {roster?.service.name}</DialogTitle>
            <DialogDescription>
              {roster
                ? [formatDay(roster.startsOn), roster.location].filter(Boolean).join(" · ")
                : ""}
            </DialogDescription>
          </DialogHeader>

          <Tabs
            value={rosterTab}
            onValueChange={(value) => setRosterTab(value as "iscritti" | "iscrivi")}
            className="gap-4"
          >
            <TabsList className="w-full sm:w-auto">
              <TabsTrigger value="iscritti">
                Iscritti{participations.length > 0 ? ` (${participations.length})` : ""}
              </TabsTrigger>
              <TabsTrigger value="iscrivi">Iscrivi</TabsTrigger>
            </TabsList>

            <TabsContent value="iscrivi" className="max-h-[55svh] overflow-y-auto pr-1">
              <FieldGroup className="grid gap-3 rounded-xl border bg-muted/30 p-3 sm:grid-cols-2">
                <Field className="sm:col-span-2" data-invalid={enrolMemberError ? true : undefined}>
                  <FieldLabel htmlFor="enrol-member">Associato</FieldLabel>
                  <Combobox
                    id="enrol-member"
                    options={(members ?? [])
                      .filter((member) => !member.deletedAt)
                      .map((member) => ({ value: member.id, label: member.name }))}
                    value={enrol.memberId}
                    onValueChange={(memberId) => {
                      setEnrolMemberError(null);
                      setEnrol({ ...enrol, memberId });
                    }}
                    placeholder="Scegli…"
                    searchPlaceholder="Cerca per nome…"
                    emptyText="Nessun associato trovato."
                    aria-invalid={enrolMemberError ? true : undefined}
                    aria-describedby={enrolMemberError ? "enrol-member-error" : undefined}
                  />
                  {enrolMemberError && (
                    <FieldError id="enrol-member-error">{enrolMemberError}</FieldError>
                  )}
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
                <Field data-invalid={enrolAmountError ? true : undefined}>
                  <FieldLabel htmlFor="enrol-amount">Importo (€)</FieldLabel>
                  <Input
                    id="enrol-amount"
                    inputMode="decimal"
                    aria-invalid={enrolAmountError ? true : undefined}
                    aria-describedby={enrolAmountError ? "enrol-amount-error" : undefined}
                    value={enrol.amount}
                    onChange={(event) => {
                      setEnrolAmountError(null);
                      setEnrol({ ...enrol, amount: event.target.value });
                    }}
                    placeholder="45,00"
                  />
                  {enrolAmountError ? (
                    <FieldError id="enrol-amount-error">{enrolAmountError}</FieldError>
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

            <TabsContent value="iscritti" className="max-h-[55svh] overflow-y-auto pr-1">
              <ParticipationList
                participations={participations}
                loading={rosterLoading}
                onEdit={openParticipation}
                onToggle={(participation) => void toggleCancelled(participation)}
              />
            </TabsContent>
          </Tabs>
        </DialogContent>
      </Dialog>

      {/* Participation form */}
      <Dialog
        open={participationForm !== null}
        onOpenChange={(open) => !open && setParticipationForm(null)}
      >
        <DialogContent className="sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>Iscrizione — {participationForm?.name}</DialogTitle>
            <DialogDescription>
              Cambiare la contribuzione ricalcola il regime IVA e sostituisce una forzatura
              precedente.
            </DialogDescription>
          </DialogHeader>

          {participationForm && (
            <FieldGroup className="grid max-h-[60svh] gap-3 overflow-y-auto pr-1">
              {participationForm.cancelled && (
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
                  value={participationForm.kind}
                  disabled={participationForm.cancelled}
                  onChange={(event) =>
                    setParticipationForm({
                      ...participationForm,
                      kind: event.target.value as ContributionKind,
                    })
                  }
                >
                  {CONTRIBUTION_KINDS.map((kind) => (
                    <option key={kind} value={kind}>
                      {CONTRIBUTION_KIND_LABELS[kind]}
                    </option>
                  ))}
                </NativeSelect>
              </Field>
              <Field data-invalid={participationAmountError ? true : undefined}>
                <FieldLabel htmlFor="participation-amount">Importo (€)</FieldLabel>
                <Input
                  id="participation-amount"
                  inputMode="decimal"
                  disabled={participationForm.cancelled}
                  aria-invalid={participationAmountError ? true : undefined}
                  aria-describedby={
                    participationAmountError ? "participation-amount-error" : undefined
                  }
                  value={participationForm.amount}
                  onChange={(event) => {
                    setParticipationAmountError(null);
                    setParticipationForm({ ...participationForm, amount: event.target.value });
                  }}
                />
                {participationAmountError ? (
                  <FieldError id="participation-amount-error">{participationAmountError}</FieldError>
                ) : (
                  <FieldDescription>Vuoto = non ancora deciso</FieldDescription>
                )}
              </Field>
              <Field>
                <FieldLabel htmlFor="participation-notes">Note</FieldLabel>
                <Input
                  id="participation-notes"
                  maxLength={500}
                  disabled={participationForm.cancelled}
                  value={participationForm.notes}
                  onChange={(event) =>
                    setParticipationForm({ ...participationForm, notes: event.target.value })
                  }
                />
              </Field>

              <div className="grid gap-3 rounded-lg border bg-muted/30 p-3">
                <div>
                  <p className="text-sm font-medium">Regime IVA</p>
                  <p className="text-xs text-muted-foreground">
                    {participationForm.basis ?? VAT_UNDETERMINED_LABEL}
                  </p>
                </div>
                <Field data-invalid={participationVatError ? true : undefined}>
                  <FieldLabel htmlFor="participation-vat">Forza il regime</FieldLabel>
                  <NativeSelect
                    id="participation-vat"
                    value={participationForm.vatRegime}
                    disabled={participationForm.cancelled}
                    aria-invalid={participationVatError ? true : undefined}
                    aria-describedby={
                      participationVatError ? "participation-vat-error" : undefined
                    }
                    onChange={(event) => {
                      setParticipationVatError(null);
                      setParticipationForm({
                        ...participationForm,
                        vatRegime: event.target.value as VatRegime | "",
                      });
                    }}
                  >
                    <option value="">Nessuna forzatura</option>
                    {VAT_REGIMES.map((regime) => (
                      <option key={regime} value={regime}>
                        {VAT_REGIME_LABELS[regime]}
                      </option>
                    ))}
                  </NativeSelect>
                  {participationVatError ? (
                    <FieldError id="participation-vat-error">{participationVatError}</FieldError>
                  ) : (
                    <FieldDescription>Il motivo è obbligatorio e registrato</FieldDescription>
                  )}
                </Field>
                <Field>
                  <FieldLabel htmlFor="participation-vat-note">Motivo</FieldLabel>
                  <Input
                    id="participation-vat-note"
                    maxLength={200}
                    disabled={participationForm.cancelled}
                    value={participationForm.vatNote}
                    onChange={(event) =>
                      setParticipationForm({ ...participationForm, vatNote: event.target.value })
                    }
                    placeholder="Accordo con il commercialista, attività commerciale…"
                  />
                </Field>
                <div className="flex flex-wrap justify-end gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={busy || participationForm.cancelled}
                    onClick={() => void decideVat(true)}
                  >
                    Ricalcola dal registro
                  </Button>
                  <Button
                    size="sm"
                    disabled={busy || participationForm.cancelled}
                    onClick={() => void decideVat(false)}
                  >
                    Applica regime
                  </Button>
                </div>
              </div>
            </FieldGroup>
          )}

          <DialogFooter>
            <Button variant="ghost" onClick={() => setParticipationForm(null)}>
              Annulla
            </Button>
            <Button
              onClick={() => void saveParticipation()}
              disabled={busy || participationForm?.cancelled}
            >
              {busy && <Spinner />} Salva
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Deleting a service: the catalogue entry goes, but only when no edition is registered */}
      <AlertDialog
        open={serviceToDelete !== null}
        onOpenChange={(open) => !open && setServiceToDelete(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Eliminare il servizio dal catalogo?</AlertDialogTitle>
            <AlertDialogDescription>
              {serviceToDelete &&
                ((editionCounts.get(serviceToDelete.id) ?? 0) > 0
                  ? `"${serviceToDelete.name}" ha edizioni registrate, anche archiviate: il servizio si elimina solo dopo aver eliminato quelle.`
                  : `"${serviceToDelete.name}" sparirà dal catalogo.`)}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy}>Annulla</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              disabled={busy}
              onClick={(event) => {
                event.preventDefault();
                void removeService();
              }}
            >
              {busy && <Spinner />} Elimina servizio
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Second confirmation: archiving the edition cancels its active registrations */}
      <Dialog open={deleteDraft !== null} onOpenChange={(open) => !open && setDeleteDraft(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Annullare le iscrizioni e archiviare l'edizione?</DialogTitle>
            <DialogDescription>
              {deleteDraft &&
                `${deleteDraft.edition.service.name} del ${formatDay(deleteDraft.edition.startsOn)} ha ${
                  deleteDraft.active === 1 ? "1 iscritto attivo" : `${deleteDraft.active} iscritti attivi`
                }. Le iscrizioni saranno annullate e l'edizione archiviata: entrambe le operazioni sono reversibili.`}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setDeleteDraft(null)}>
              Annulla
            </Button>
            <Button
              variant="destructive"
              onClick={() => void confirmRemoveEdition()}
              disabled={busy}
            >
              {busy && <Spinner />} Annulla iscrizioni ed elimina
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
