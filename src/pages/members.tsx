import { AlertCircle, History, Plus, Search, Trash2 } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { useSearchParams } from "react-router";
import { toast } from "sonner";

import { MemberFormDialog } from "@/components/members/member-form-dialog";
import { MemberList } from "@/components/members/member-list";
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
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { api, type Member } from "@/lib/api";
import { messageOf } from "@/lib/format";
import {
  CARD_TYPES,
  CARD_TYPE_LABELS,
  RUOLI,
  RUOLO_LABELS,
  type CardType,
  type Ruolo,
} from "@/lib/member-fields";
import { CARD_TYPE_VIEW_KEY, isCardType } from "@/lib/member-form";

export default function MembersPage() {
  const [members, setMembers] = useState<Member[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [showFormer, setShowFormer] = useState(false);
  /** Empty means "every role". */
  const [ruoloFilter, setRuoloFilter] = useState<Ruolo | "">("");
  const [searchParams, setSearchParams] = useSearchParams();
  // A shared link wins, then this browser's last choice, then the AMA card.
  const [cardTypeView, setCardTypeView] = useState<CardType>(() => {
    const fromUrl = searchParams.get("tipo");
    if (isCardType(fromUrl)) return fromUrl;
    try {
      const stored = window.localStorage.getItem(CARD_TYPE_VIEW_KEY);
      return isCardType(stored) ? stored : "ama";
    } catch {
      return "ama";
    }
  });

  function changeCardTypeView(type: CardType) {
    setCardTypeView(type);
    try {
      window.localStorage.setItem(CARD_TYPE_VIEW_KEY, type);
    } catch {
      // Storage can be unavailable (private mode): the view still switches.
    }
    const params = new URLSearchParams(searchParams);
    params.set("tipo", type);
    setSearchParams(params, { replace: true });
  }

  const visibleMembers =
    ruoloFilter === "" ? members : members.filter((member) => member.ruolo === ruoloFilter);

  /** The member the editor seeds from; null registers a new one. */
  const [editing, setEditing] = useState<Member | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [deleting, setDeleting] = useState<Member | null>(null);
  const [restoringId, setRestoringId] = useState<string | null>(null);

  const load = useCallback(async (search: string, includeFormer: boolean) => {
    try {
      const { members: list } = await api.listMembers(search, includeFormer);
      setMembers(list);
      setLoadError(null);
    } catch (error) {
      // The table keeps the last list it had; the alert says it may be stale.
      setLoadError(messageOf(error));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timeout = setTimeout(() => void load(query, showFormer), 200);
    return () => clearTimeout(timeout);
  }, [query, showFormer, load]);

  function replaceMember(member: Member) {
    setMembers((current) => current.map((item) => (item.id === member.id ? member : item)));
  }

  /** A save inserts a new member in order, or replaces the row that was edited. */
  function upsertMember(member: Member) {
    if (members.some((item) => item.id === member.id)) {
      replaceMember(member);
      return;
    }
    setMembers((current) => [...current, member].sort((a, b) => a.name.localeCompare(b.name, "it")));
  }

  /** An archived or restored member leaves the list, unless «Cessati» is on. */
  function applyArchiveState(member: Member) {
    if (showFormer) replaceMember(member);
    else setMembers((current) => current.filter((item) => item.id !== member.id));
  }

  function openCreate() {
    setEditing(null);
    setShowForm(true);
  }

  function openEdit(member: Member) {
    setEditing(member);
    setShowForm(true);
  }

  async function confirmArchive() {
    if (!deleting) return;
    try {
      const { member } = await api.deleteMember(deleting.id);
      applyArchiveState(member);
      toast.success("Associato archiviato: lo trovi in «Cessati».");
      setDeleting(null);
    } catch (error) {
      toast.error(messageOf(error));
    }
  }

  async function restoreMember(member: Member) {
    setRestoringId(member.id);
    try {
      const { member: restored } = await api.restoreMember(member.id);
      applyArchiveState(restored);
      toast.success("Associato ripristinato.");
    } catch (error) {
      toast.error(messageOf(error));
    } finally {
      setRestoringId(null);
    }
  }

  return (
    <div className="grid grid-cols-1 gap-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:flex-wrap sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Associati</h1>
          <p className="text-sm text-muted-foreground">
            {loading
              ? "Caricamento…"
              : `${visibleMembers.length} ${visibleMembers.length === 1 ? "associato" : "associati"}${showFormer ? " (inclusi cessati)" : ""}${ruoloFilter ? " · filtrato per ruolo" : ""}.`}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <InputGroup className="h-11 min-w-0 flex-1 sm:w-64 sm:flex-none md:h-9">
            <InputGroupAddon>
              <Search />
            </InputGroupAddon>
            <InputGroupInput
              className="h-full"
              placeholder="Nome, email o codice fiscale"
              aria-label="Cerca associati"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          </InputGroup>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                variant={showFormer ? "secondary" : "outline"}
                aria-pressed={showFormer}
                aria-label={showFormer ? "Nascondi i cessati" : "Mostra i cessati"}
                className="h-11 shrink-0 px-2.5 sm:px-3 md:h-9"
                onClick={() => setShowFormer((value) => !value)}
              >
                <History className="size-4" />
                <span className="hidden sm:inline">Cessati</span>
              </Button>
            </TooltipTrigger>
            <TooltipContent>
              {showFormer ? "Nascondi cessati e archiviati" : "Mostra cessati e archiviati"}
            </TooltipContent>
          </Tooltip>
          <Button onClick={openCreate} className="h-11 shrink-0 md:h-9" aria-label="Aggiungi associato">
            <Plus className="size-4" />
            <span className="hidden sm:inline">Aggiungi</span>
          </Button>
        </div>
      </div>

      {loadError && (
        <Alert variant="destructive">
          <AlertCircle />
          <AlertTitle>Elenco non aggiornato</AlertTitle>
          <AlertDescription>{loadError}</AlertDescription>
        </Alert>
      )}

      {/* Each label travels with its own control: on a narrow screen the two
          take a full row each, instead of leaving «Ruolo» orphaned above its
          select on the previous line. */}
      <div className="flex flex-wrap gap-3">
        <div className="grid w-full gap-1.5 sm:w-56">
          <Label htmlFor="card-type-view" className="text-sm font-normal text-muted-foreground">
            Calcola su
          </Label>
          <NativeSelect
            id="card-type-view"
            value={cardTypeView}
            onChange={(event) => changeCardTypeView(event.target.value as CardType)}
            aria-label="Tipo di tessera su cui calcolare lo stato"
            className="h-11 w-full md:h-9"
          >
            {CARD_TYPES.map((type) => (
              <option key={type} value={type}>
                {CARD_TYPE_LABELS[type]}
              </option>
            ))}
          </NativeSelect>
        </div>
        <div className="grid w-full gap-1.5 sm:w-56">
          <Label htmlFor="ruolo-filter" className="text-sm font-normal text-muted-foreground">
            Ruolo
          </Label>
          <NativeSelect
            id="ruolo-filter"
            value={ruoloFilter}
            onChange={(event) => setRuoloFilter(event.target.value as Ruolo | "")}
            aria-label="Filtra gli associati per ruolo"
            className="h-11 w-full md:h-9"
          >
            <option value="">Tutti i ruoli</option>
            {RUOLI.map((value) => (
              <option key={value} value={value}>
                {RUOLO_LABELS[value]}
              </option>
            ))}
          </NativeSelect>
        </div>
      </div>

      <MemberList
        members={visibleMembers}
        totalCount={members.length}
        loading={loading}
        query={query}
        showFormer={showFormer}
        cardTypeView={cardTypeView}
        restoringId={restoringId}
        onEdit={openEdit}
        onDelete={setDeleting}
        onRestore={(member) => void restoreMember(member)}
        onClearRoleFilter={() => setRuoloFilter("")}
        onCreate={openCreate}
      />

      <p className="text-sm text-muted-foreground">
        Gli associati si possono registrare anche da ChatGPT o Claude collegati: vedi{" "}
        <span className="font-medium text-foreground">Connessioni AI</span>.
      </p>

      <MemberFormDialog
        open={showForm}
        member={editing}
        onOpenChange={(open) => {
          setShowForm(open);
          if (!open) setEditing(null);
        }}
        onSaved={upsertMember}
      />

      <Dialog open={deleting !== null} onOpenChange={(open) => !open && setDeleting(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Archiviare l'associato?</DialogTitle>
            <DialogDescription>
              {deleting
                ? `"${deleting.name}" non comparirà più nell'elenco, ma resta nel registro con le sue tessere. Puoi ripristinarlo da «Cessati».`
                : ""}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setDeleting(null)}>
              Annulla
            </Button>
            <Button variant="destructive" onClick={() => void confirmArchive()}>
              <Trash2 className="size-4" /> Archivia
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
