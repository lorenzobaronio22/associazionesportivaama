import {
  CalendarDays,
  CircleAlert,
  Loader2,
  Pencil,
  Plus,
  RotateCcw,
  Trash2,
  X,
} from "lucide-react";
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
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import {
  api,
  formatDay,
  formatEuro,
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

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : "Si è verificato un errore. Riprova.";
}

/** Parses "45,00" / "45.00" into cents. NaN means the text is not a number. */
function parseCents(value: string): number | null {
  const text = value.replace(/[€\s]/g, "").replace(",", ".");
  if (!text) return null;
  const amount = Number(text);
  if (!Number.isFinite(amount) || amount < 0) return Number.NaN;
  return Math.round(amount * 100);
}

function centsToInput(cents: number | null): string {
  return cents === null ? "" : (cents / 100).toFixed(2).replace(".", ",");
}

function Field({
  label,
  htmlFor,
  hint,
  className,
  children,
}: {
  label: string;
  htmlFor: string;
  hint?: string;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div className={`grid gap-1.5 ${className ?? ""}`}>
      <Label htmlFor={htmlFor}>{label}</Label>
      {children}
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

/** The regime is a frozen decision, so the badge carries its reason. */
function VatBadge({ regime, basis }: { regime: VatRegime | null; basis: string | null }) {
  const variant = regime === null ? "outline" : regime === "taxable" ? "destructive" : "secondary";
  return (
    <Badge variant={variant} className="font-normal" title={basis ?? VAT_UNDETERMINED_LABEL}>
      {vatRegimeLabel(regime)}
    </Badge>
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

export default function ServicesPage() {
  const [services, setServices] = useState<Service[]>([]);
  const [editions, setEditions] = useState<EditionView[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const [serviceDraft, setServiceDraft] = useState<ServiceForm | null>(null);
  const [editionDraft, setEditionDraft] = useState<EditionForm | null>(null);

  const [roster, setRoster] = useState<EditionView | null>(null);
  const [participations, setParticipations] = useState<ParticipationView[]>([]);
  const [rosterLoading, setRosterLoading] = useState(false);
  const [members, setMembers] = useState<Member[] | null>(null);
  const [enrol, setEnrol] = useState<EnrolForm>(emptyEnrol());
  const [participationForm, setParticipationForm] = useState<ParticipationForm | null>(null);
  const [deleteDraft, setDeleteDraft] = useState<{ edition: EditionView; active: number } | null>(
    null,
  );
  const [serviceToDelete, setServiceToDelete] = useState<Service | null>(null);
  const [showArchived, setShowArchived] = useState(false);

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
  const visibleEditions = useMemo(
    () =>
      (showArchived ? [...serviceEditions, ...archivedEditions] : serviceEditions).sort((a, b) =>
        a.startsOn.localeCompare(b.startsOn),
      ),
    [showArchived, serviceEditions, archivedEditions],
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
    const priceCents = parseCents(editionDraft.price);
    if (Number.isNaN(priceCents)) {
      toast.error("Prezzo non valido.");
      return;
    }

    setBusy(true);
    try {
      const payload: EditionInput = {
        serviceId: editionDraft.serviceId,
        startsOn: editionDraft.startsOn,
        endsOn: editionDraft.endsOn || null,
        location: editionDraft.location.trim() || null,
        issuer: editionDraft.issuer || null,
        priceCents,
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

  const refreshRoster = useCallback(async (editionId: string) => {
    const result = await api.listEditionParticipations(editionId);
    setParticipations(result.participations);
  }, []);

  async function openRoster(edition: EditionView) {
    setRoster(edition);
    setEnrol(emptyEnrol());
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
    if (!enrol.memberId) {
      toast.error("Scegli l'associato da iscrivere.");
      return;
    }
    const amountCents = parseCents(enrol.amount);
    if (Number.isNaN(amountCents)) {
      toast.error("Importo non valido.");
      return;
    }

    setBusy(true);
    try {
      await api.addParticipation(roster.id, {
        memberId: enrol.memberId,
        contributionKind: enrol.kind,
        amountCents,
        notes: enrol.notes.trim() || null,
      });
      toast.success("Associato iscritto.");
      setEnrol(emptyEnrol());
      await refreshRoster(roster.id);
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
    const amountCents = parseCents(participationForm.amount);
    if (Number.isNaN(amountCents)) {
      toast.error("Importo non valido.");
      return;
    }

    setBusy(true);
    try {
      await api.updateParticipation(participationForm.id, {
        contributionKind: participationForm.kind,
        amountCents,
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
      toast.error("Scegli il regime IVA da applicare.");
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
          <Loader2 className="size-4 animate-spin" /> Caricamento…
        </div>
      ) : services.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center gap-3 px-6 py-16 text-center">
            <div className="grid size-10 place-items-center rounded-full bg-accent text-accent-foreground">
              <CalendarDays className="size-5" />
            </div>
            <div>
              <p className="font-medium">Nessun servizio a catalogo</p>
              <p className="text-sm text-muted-foreground">
                Crea la prima voce (un evento, un retreat, una formazione) e poi le sue edizioni.
              </p>
            </div>
            <Button size="sm" onClick={() => setServiceDraft(emptyServiceForm())}>
              <Plus className="size-4" /> Nuovo servizio
            </Button>
          </CardContent>
        </Card>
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
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3">
                    <p className="text-sm font-medium">Edizioni</p>
                    <div className="flex flex-wrap items-center gap-2">
                      {archivedEditions.length > 0 && (
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => setShowArchived((value) => !value)}
                        >
                          {showArchived
                            ? "Nascondi archiviate"
                            : `Mostra archiviate (${archivedEditions.length})`}
                        </Button>
                      )}
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => setEditionDraft(emptyEditionForm(selected.id))}
                      >
                        <Plus className="size-4" /> Nuova edizione
                      </Button>
                    </div>
                  </div>
                  <CardContent className="px-0">
                    {visibleEditions.length === 0 ? (
                      <p className="px-4 py-10 text-center text-sm text-muted-foreground">
                        Nessuna edizione: aggiungi quando e dove si tiene.
                      </p>
                    ) : (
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
                            {visibleEditions.map((edition) => (
                              <TableRow
                                key={edition.id}
                                className={edition.deletedAt ? "opacity-60" : undefined}
                              >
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
                                <TableCell className="whitespace-normal">
                                  {edition.location || "—"}
                                </TableCell>
                                <TableCell>
                                  {edition.issuer ? ISSUER_LABELS[edition.issuer] : "—"}
                                </TableCell>
                                <TableCell>{formatEuro(edition.priceCents)}</TableCell>
                                <TableCell className="pr-4">
                                  <div className="flex items-center justify-end gap-1">
                                    {edition.deletedAt ? (
                                      <Button
                                        size="sm"
                                        variant="outline"
                                        aria-label={`Ripristina edizione del ${formatDay(edition.startsOn)}`}
                                        onClick={() => void restoreEdition(edition)}
                                      >
                                        <RotateCcw className="size-4" /> Ripristina
                                      </Button>
                                    ) : (
                                      <>
                                        <Button
                                          size="sm"
                                          variant="outline"
                                          onClick={() => void openRoster(edition)}
                                        >
                                          Iscritti
                                        </Button>
                                        <Button
                                          variant="ghost"
                                          size="icon"
                                          aria-label={`Modifica edizione del ${formatDay(edition.startsOn)}`}
                                          onClick={() => setEditionDraft(editionFormFrom(edition))}
                                        >
                                          <Pencil className="size-4" />
                                        </Button>
                                        <Button
                                          variant="ghost"
                                          size="icon"
                                          aria-label={`Elimina edizione del ${formatDay(edition.startsOn)}`}
                                          className="text-muted-foreground hover:text-destructive"
                                          onClick={() => void removeEdition(edition)}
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
                    )}
                  </CardContent>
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
            <div className="grid gap-3">
              <Field label="Nome" htmlFor="service-name">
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
              <Field label="Categoria" htmlFor="service-category">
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
              <Field label="Descrizione" htmlFor="service-description">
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
            </div>
          )}
          <DialogFooter>
            <Button variant="ghost" onClick={() => setServiceDraft(null)}>
              Annulla
            </Button>
            <Button onClick={() => void saveService()} disabled={busy}>
              {busy && <Loader2 className="size-4 animate-spin" />} Salva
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
            <div className="grid max-h-[60svh] gap-3 overflow-y-auto pr-1 sm:grid-cols-2">
              <Field label="Primo giorno" htmlFor="edition-start">
                <Input
                  id="edition-start"
                  type="date"
                  value={editionDraft.startsOn}
                  onChange={(event) =>
                    setEditionDraft({ ...editionDraft, startsOn: event.target.value })
                  }
                />
              </Field>
              <Field label="Ultimo giorno" htmlFor="edition-end" hint="Vuoto se dura un giorno">
                <Input
                  id="edition-end"
                  type="date"
                  value={editionDraft.endsOn}
                  onChange={(event) =>
                    setEditionDraft({ ...editionDraft, endsOn: event.target.value })
                  }
                />
              </Field>
              <Field label="Luogo" htmlFor="edition-location" className="sm:col-span-2">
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
              <Field label="Ente di inquadramento" htmlFor="edition-issuer">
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
              <Field label="Prezzo proposto (€)" htmlFor="edition-price" hint="L'importo effettivo va sull'iscrizione">
                <Input
                  id="edition-price"
                  inputMode="decimal"
                  value={editionDraft.price}
                  onChange={(event) =>
                    setEditionDraft({ ...editionDraft, price: event.target.value })
                  }
                  placeholder="45,00"
                />
              </Field>
              <Field label="Note" htmlFor="edition-notes" className="sm:col-span-2">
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
            </div>
          )}
          <DialogFooter>
            <Button variant="ghost" onClick={() => setEditionDraft(null)}>
              Annulla
            </Button>
            <Button onClick={() => void saveEdition()} disabled={busy}>
              {busy && <Loader2 className="size-4 animate-spin" />} Salva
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

          <div className="grid max-h-[65svh] gap-4 overflow-y-auto pr-1">
            <div className="grid gap-3 rounded-xl border bg-muted/30 p-3 sm:grid-cols-2">
              <Field label="Associato" htmlFor="enrol-member" className="sm:col-span-2">
                <NativeSelect
                  id="enrol-member"
                  value={enrol.memberId}
                  onChange={(event) => setEnrol({ ...enrol, memberId: event.target.value })}
                >
                  <option value="">Scegli…</option>
                  {(members ?? [])
                    .filter((member) => !member.deletedAt)
                    .map((member) => (
                      <option key={member.id} value={member.id}>
                        {member.name}
                      </option>
                    ))}
                </NativeSelect>
              </Field>
              <Field label="Contribuzione" htmlFor="enrol-kind">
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
              <Field label="Importo (€)" htmlFor="enrol-amount" hint="Vuoto se non ancora deciso">
                <Input
                  id="enrol-amount"
                  inputMode="decimal"
                  value={enrol.amount}
                  onChange={(event) => setEnrol({ ...enrol, amount: event.target.value })}
                  placeholder="45,00"
                />
              </Field>
              <Field label="Note" htmlFor="enrol-notes" className="sm:col-span-2">
                <Input
                  id="enrol-notes"
                  maxLength={500}
                  value={enrol.notes}
                  onChange={(event) => setEnrol({ ...enrol, notes: event.target.value })}
                />
              </Field>
              <div className="flex justify-end sm:col-span-2">
                <Button onClick={() => void addParticipation()} disabled={busy}>
                  {busy ? <Loader2 className="size-4 animate-spin" /> : <Plus className="size-4" />}
                  Iscrivi
                </Button>
              </div>
            </div>

            {rosterLoading ? (
              <p className="flex items-center gap-2 py-6 text-sm text-muted-foreground">
                <Loader2 className="size-4 animate-spin" /> Caricamento…
              </p>
            ) : participations.length === 0 ? (
              <p className="py-6 text-center text-sm text-muted-foreground">
                Nessun iscritto a questa edizione.
              </p>
            ) : (
              <ul className="grid gap-2">
                {participations.map((participation) => (
                  <li
                    key={participation.id}
                    className={`rounded-lg border bg-card p-3 ${
                      participation.cancelledAt ? "opacity-60" : ""
                    }`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="text-sm font-medium break-words">
                            {participation.member.name}
                          </p>
                          {participation.cancelledAt && <Badge variant="outline">Annullata</Badge>}
                          <Badge variant="secondary" className="font-normal">
                            {CONTRIBUTION_KIND_LABELS[participation.contributionKind]}
                          </Badge>
                          <VatBadge
                            regime={participation.vatRegime}
                            basis={participation.vatBasis}
                          />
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
                          onClick={() => openParticipation(participation)}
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
                          onClick={() => void toggleCancelled(participation)}
                        >
                          {participation.cancelledAt ? (
                            <RotateCcw className="size-4" />
                          ) : (
                            <X className="size-4" />
                          )}
                        </Button>
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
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
            <div className="grid max-h-[60svh] gap-3 overflow-y-auto pr-1">
              {participationForm.cancelled && (
                <Alert variant="destructive">
                  <CircleAlert className="size-4" />
                  <AlertTitle>Iscrizione annullata</AlertTitle>
                  <AlertDescription>Ripristinala prima di modificarla.</AlertDescription>
                </Alert>
              )}
              <Field label="Contribuzione" htmlFor="participation-kind">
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
              <Field label="Importo (€)" htmlFor="participation-amount" hint="Vuoto = non ancora deciso">
                <Input
                  id="participation-amount"
                  inputMode="decimal"
                  disabled={participationForm.cancelled}
                  value={participationForm.amount}
                  onChange={(event) =>
                    setParticipationForm({ ...participationForm, amount: event.target.value })
                  }
                />
              </Field>
              <Field label="Note" htmlFor="participation-notes">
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
                <Field label="Forza il regime" htmlFor="participation-vat" hint="Il motivo è obbligatorio e registrato">
                  <NativeSelect
                    id="participation-vat"
                    value={participationForm.vatRegime}
                    disabled={participationForm.cancelled}
                    onChange={(event) =>
                      setParticipationForm({
                        ...participationForm,
                        vatRegime: event.target.value as VatRegime | "",
                      })
                    }
                  >
                    <option value="">Nessuna forzatura</option>
                    {VAT_REGIMES.map((regime) => (
                      <option key={regime} value={regime}>
                        {VAT_REGIME_LABELS[regime]}
                      </option>
                    ))}
                  </NativeSelect>
                </Field>
                <Field label="Motivo" htmlFor="participation-vat-note">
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
                    disabled={busy || participationForm.cancelled || !participationForm.vatRegime}
                    onClick={() => void decideVat(false)}
                  >
                    Applica regime
                  </Button>
                </div>
              </div>
            </div>
          )}

          <DialogFooter>
            <Button variant="ghost" onClick={() => setParticipationForm(null)}>
              Annulla
            </Button>
            <Button
              onClick={() => void saveParticipation()}
              disabled={busy || participationForm?.cancelled}
            >
              {busy && <Loader2 className="size-4 animate-spin" />} Salva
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
              {busy && <Loader2 className="size-4 animate-spin" />} Elimina servizio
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
              {busy && <Loader2 className="size-4 animate-spin" />} Annulla iscrizioni ed elimina
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
