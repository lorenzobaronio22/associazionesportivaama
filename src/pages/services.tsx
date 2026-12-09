import { CalendarDays, Pencil, Plus, Trash2 } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";

import {
  DeleteEditionDialog,
  type DeleteEditionDraft,
} from "@/components/services/delete-edition-dialog";
import { DeleteServiceDialog } from "@/components/services/delete-service-dialog";
import { EditionDialog } from "@/components/services/edition-dialog";
import { EditionTable } from "@/components/services/edition-table";
import { RosterDialog } from "@/components/services/roster-dialog";
import { ServiceDialog } from "@/components/services/service-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { Spinner } from "@/components/ui/spinner";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { api, type EditionView, type Member, type Service } from "@/lib/api";
import { messageOf } from "@/lib/format";
import { SERVICE_CATEGORY_LABELS } from "@/lib/catalog-fields";
import {
  editionFormFrom,
  emptyEditionForm,
  emptyServiceForm,
  serviceFormFrom,
  type EditionForm,
  type ServiceForm,
} from "@/lib/service-form";

/**
 * The catalogue, its editions and their rosters. The page owns the data and
 * which dialog is open; every form, its errors and its own calls live in the
 * dialog that shows them.
 */
export default function ServicesPage() {
  const [services, setServices] = useState<Service[]>([]);
  const [editions, setEditions] = useState<EditionView[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const [serviceDraft, setServiceDraft] = useState<ServiceForm | null>(null);
  const [editionDraft, setEditionDraft] = useState<EditionForm | null>(null);
  const [roster, setRoster] = useState<EditionView | null>(null);
  const [serviceToDelete, setServiceToDelete] = useState<Service | null>(null);
  const [deleteDraft, setDeleteDraft] = useState<DeleteEditionDraft | null>(null);
  const [detailTab, setDetailTab] = useState<"edizioni" | "archiviate">("edizioni");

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

  /**
   * The member list is read once per page visit and shared by every roster:
   * a ref keeps the loader stable, so opening a second roster neither refetches
   * it nor retriggers the first roster's effect.
   */
  const membersCache = useRef<Member[] | null>(null);
  const loadMembers = useCallback(async (): Promise<Member[]> => {
    if (membersCache.current) return membersCache.current;
    const loaded = (await api.listMembers()).members;
    membersCache.current = loaded;
    return loaded;
  }, []);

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

  async function removeService() {
    setServiceToDelete(null);
    setSelectedId(null);
    await loadAll();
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

  async function restoreEdition(edition: EditionView) {
    try {
      await api.restoreEdition(edition.id);
      toast.success("Edizione ripristinata.");
      await loadAll();
    } catch (error) {
      toast.error(messageOf(error));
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
                        onClick={() => setServiceDraft(serviceFormFrom(selected))}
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
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => setEditionDraft(emptyEditionForm(selected.id))}
                      >
                        <Plus className="size-4" /> Nuova edizione
                      </Button>
                    </div>
                    <CardContent className="px-0">
                      <TabsContent value="edizioni">
                        <EditionTable
                          editions={sortedEditions}
                          emptyText="Nessuna edizione: aggiungi quando e dove si tiene."
                          onRoster={setRoster}
                          onEdit={(edition) => setEditionDraft(editionFormFrom(edition))}
                          onDelete={(edition) => void removeEdition(edition)}
                          onRestore={(edition) => void restoreEdition(edition)}
                        />
                      </TabsContent>
                      <TabsContent value="archiviate">
                        <EditionTable
                          editions={sortedArchivedEditions}
                          emptyText="Nessuna edizione archiviata."
                          onRoster={setRoster}
                          onEdit={(edition) => setEditionDraft(editionFormFrom(edition))}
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

      <ServiceDialog
        draft={serviceDraft}
        onClose={() => setServiceDraft(null)}
        onSaved={async () => {
          setServiceDraft(null);
          await loadAll();
        }}
      />

      <EditionDialog
        draft={editionDraft}
        onClose={() => setEditionDraft(null)}
        onSaved={async () => {
          setEditionDraft(null);
          await loadAll();
        }}
      />

      <RosterDialog edition={roster} loadMembers={loadMembers} onClose={() => setRoster(null)} />

      <DeleteServiceDialog
        service={serviceToDelete}
        editionCount={serviceToDelete ? (editionCounts.get(serviceToDelete.id) ?? 0) : 0}
        onClose={() => setServiceToDelete(null)}
        onDeleted={removeService}
      />

      <DeleteEditionDialog
        draft={deleteDraft}
        onClose={() => setDeleteDraft(null)}
        onArchived={async () => {
          if (roster?.id === deleteDraft?.edition.id) setRoster(null);
          setDeleteDraft(null);
          await loadAll();
        }}
      />
    </div>
  );
}
