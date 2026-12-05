import {
  AlertCircle,
  Hash,
  History,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  Trash2,
  UserRound,
} from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { useSearchParams } from "react-router";
import { toast } from "sonner";

import { MemberServices } from "@/components/member-services";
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
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import {
  api,
  centsToInput,
  formatDay,
  formatEuro,
  readCents,
  type CardInput,
  type CardNumerator,
  type Member,
  type MemberCard,
  type MemberInput,
} from "@/lib/api";
import {
  CARD_TIERS,
  CARD_TIER_LABELS,
  CARD_TYPES,
  CARD_TYPE_LABELS,
  COMPLETION_FIELD_LABELS,
  MEMBER_STATUSES,
  RENEWAL_STATE_LABELS,
  RUOLI,
  RUOLO_LABELS,
  STATUS_LABELS,
  type CardTier,
  type CardType,
  type MemberStatus,
  type Ruolo,
} from "@/lib/member-fields";
import { normalizeName, renewalOf } from "@/lib/member-rules";

/** Which card type drives the "Tessera …" column: stored per browser, AMA by default. */
const CARD_TYPE_VIEW_KEY = "iam-app.cardTypeView";

function isCardType(value: string | null | undefined): value is CardType {
  return value !== null && value !== undefined && (CARD_TYPES as readonly string[]).includes(value);
}

interface MemberForm {
  name: string;
  birthDate: string;
  birthPlace: string;
  birthProvince: string;
  birthCountry: string;
  codiceFiscale: string;
  email: string;
  phone: string;
  ruolo: Ruolo;
  status: MemberStatus;
  joinedAt: string;
  whatsappGroup: boolean;
  welcomeEmailSentAt: string;
  notes: string;
}

function emptyForm(): MemberForm {
  return {
    name: "",
    birthDate: "",
    birthPlace: "",
    birthProvince: "",
    birthCountry: "IT",
    codiceFiscale: "",
    email: "",
    phone: "",
    ruolo: "socio",
    status: "active",
    // Often unknown at registration: the domain accepts an empty date.
    joinedAt: "",
    whatsappGroup: false,
    welcomeEmailSentAt: "",
    notes: "",
  };
}

function formFrom(member: Member): MemberForm {
  return {
    name: member.name,
    birthDate: member.birthDate ?? "",
    birthPlace: member.birthPlace ?? "",
    birthProvince: member.birthProvince ?? "",
    birthCountry: member.birthCountry ?? "",
    codiceFiscale: member.codiceFiscale ?? "",
    email: member.email ?? "",
    phone: member.phone ?? "",
    ruolo: member.ruolo,
    status: member.status,
    joinedAt: member.joinedAt ?? "",
    whatsappGroup: member.whatsappGroup,
    welcomeEmailSentAt: member.welcomeEmailSentAt ?? "",
    notes: member.notes ?? "",
  };
}

/** Empty inputs mean "no value", which the API stores as null. */
function toPayload(form: MemberForm): MemberInput {
  return {
    name: form.name.trim(),
    birthDate: form.birthDate || null,
    birthPlace: form.birthPlace.trim() || null,
    birthProvince: form.birthProvince.trim() || null,
    birthCountry: form.birthCountry.trim() || null,
    codiceFiscale: form.codiceFiscale.trim() || null,
    email: form.email.trim() || null,
    phone: form.phone.trim() || null,
    ruolo: form.ruolo,
    status: form.status,
    joinedAt: form.joinedAt || null,
    whatsappGroup: form.whatsappGroup,
    welcomeEmailSentAt: form.welcomeEmailSentAt || null,
    notes: form.notes.trim() || null,
  };
}

interface CardForm {
  type: CardType;
  tier: CardTier | "";
  cardNumber: string;
  issuedOn: string;
  expiresOn: string;
  amount: string;
  fee: string;
}

function emptyCardForm(): CardForm {
  return {
    type: "csen_member",
    tier: "",
    cardNumber: "",
    issuedOn: "",
    expiresOn: "",
    amount: "",
    fee: "",
  };
}

function cardFormFrom(card: MemberCard): CardForm {
  return {
    type: card.type,
    tier: card.tier ?? "",
    cardNumber: card.cardNumber ?? "",
    issuedOn: card.issuedOn ?? "",
    expiresOn: card.expiresOn,
    amount: centsToInput(card.amountCents),
    fee: centsToInput(card.feeCents),
  };
}

/** The domain's own rule, so an empty name shows the API's message. */
function nameErrorOf(name: string): string | null {
  try {
    normalizeName(name);
    return null;
  } catch (error) {
    return error instanceof Error ? error.message : null;
  }
}

function contactLine(member: Member): string {
  return [member.email, member.phone].filter(Boolean).join(" · ");
}

function StatusBadge({ status }: { status: MemberStatus }) {
  if (status === "active") return null;
  return <Badge variant={status === "suspended" ? "destructive" : "outline"}>{STATUS_LABELS[status]}</Badge>;
}

/** State and expiry of the member's cards of the type currently shown. */
function RenewalCell({ member, type }: { member: Member; type: CardType }) {
  const renewal = renewalOf(member.cards, type);
  const variant =
    renewal.renewalState === "valid" ? "secondary" : renewal.renewalState === "expiring" ? "default" : "outline";
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <Badge variant={variant} className="font-normal">
        {RENEWAL_STATE_LABELS[renewal.renewalState]}
      </Badge>
      {renewal.validUntil && (
        <span className="text-xs text-muted-foreground">fino al {formatDay(renewal.validUntil)}</span>
      )}
    </div>
  );
}

function MissingHint({ fields }: { fields: Member["missingFields"] }) {
  if (fields.length === 0) return null;
  const labels = fields.map((field) => COMPLETION_FIELD_LABELS[field]).join(", ");
  // Spelled out, not a tooltip: a phone cannot hover, and the list is the
  // whole point of the hint.
  return (
    <span className="text-xs text-muted-foreground">
      <AlertCircle className="mr-1 inline size-3 align-text-bottom" />
      {fields.length === 1 ? "1 dato mancante" : `${fields.length} dati mancanti`}: {labels}
    </span>
  );
}

function MemberActions({
  member,
  restoring,
  onEdit,
  onDelete,
  onRestore,
}: {
  member: Member;
  restoring: boolean;
  onEdit: () => void;
  onDelete: () => void;
  onRestore: () => void;
}) {
  if (member.deletedAt) {
    return (
      <div className="flex shrink-0 items-center justify-end">
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-11 px-2.5 sm:px-3 md:h-8"
          aria-label={`Ripristina ${member.name}`}
          disabled={restoring}
          onClick={onRestore}
        >
          {restoring ? <Spinner /> : <RotateCcw className="size-4" />}
          <span className="hidden sm:inline">Ripristina</span>
        </Button>
      </div>
    );
  }

  return (
    <div className="flex shrink-0 items-center justify-end">
      <Button
        variant="ghost"
        size="icon"
        className="size-11 md:size-9"
        aria-label={`Modifica ${member.name}`}
        onClick={onEdit}
      >
        <Pencil className="size-4" />
      </Button>
      <Button
        variant="ghost"
        size="icon"
        aria-label={`Archivia ${member.name}`}
        className="size-11 text-muted-foreground hover:text-destructive md:size-9"
        onClick={onDelete}
      >
        <Trash2 className="size-4" />
      </Button>
    </div>
  );
}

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

  const [editing, setEditing] = useState<Member | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState<MemberForm>(emptyForm);
  const [saving, setSaving] = useState(false);
  /** Field-level validation: the message stays under the control, not in a toast. */
  const [nameError, setNameError] = useState<string | null>(null);

  const [cardDraft, setCardDraft] = useState<{ id: string | null; form: CardForm } | null>(null);
  const [removingCardId, setRemovingCardId] = useState<string | null>(null);
  const [savingCard, setSavingCard] = useState(false);
  const [amountError, setAmountError] = useState<string | null>(null);
  const [feeError, setFeeError] = useState<string | null>(null);
  /** Active numerators, so the card form only offers the number it can fill. */
  const [numerators, setNumerators] = useState<CardNumerator[]>([]);
  const [fillingNumber, setFillingNumber] = useState(false);

  const [deleting, setDeleting] = useState<Member | null>(null);
  const [restoringId, setRestoringId] = useState<string | null>(null);

  const load = useCallback(async (search: string, includeFormer: boolean) => {
    try {
      const { members: list } = await api.listMembers(search, includeFormer);
      setMembers(list);
      setLoadError(null);
    } catch (error) {
      // The table keeps the last list it had; the alert says it may be stale.
      setLoadError(error instanceof Error ? error.message : "Impossibile caricare gli associati.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timeout = setTimeout(() => void load(query, showFormer), 200);
    return () => clearTimeout(timeout);
  }, [query, showFormer, load]);

  const loadNumerators = useCallback(async () => {
    try {
      const { numerators: list } = await api.listNumerators();
      setNumerators(list);
    } catch {
      // The quick button is a convenience: without the list it stays hidden.
      setNumerators([]);
    }
  }, []);

  useEffect(() => {
    void loadNumerators();
  }, [loadNumerators]);

  function hasActiveNumerator(type: CardType): boolean {
    return numerators.some((numerator) => numerator.cardType === type && !numerator.deletedAt);
  }

  function replaceMember(member: Member) {
    setMembers((current) => current.map((item) => (item.id === member.id ? member : item)));
  }

  function openCreate() {
    setEditing(null);
    setForm(emptyForm());
    setNameError(null);
    setCardDraft(null);
    setAmountError(null);
    setFeeError(null);
    setRemovingCardId(null);
    setShowForm(true);
  }

  function openEdit(member: Member) {
    setEditing(member);
    setForm(formFrom(member));
    setNameError(null);
    setCardDraft(null);
    setAmountError(null);
    setFeeError(null);
    setRemovingCardId(null);
    setShowForm(true);
  }

  function update<K extends keyof MemberForm>(key: K, value: MemberForm[K]) {
    setForm((current) => ({ ...current, [key]: value }));
  }

  async function save(event: React.FormEvent) {
    event.preventDefault();
    const nameError = nameErrorOf(form.name);
    if (nameError) {
      setNameError(nameError);
      return;
    }

    setSaving(true);
    try {
      const payload = toPayload(form);
      if (editing) {
        const { member } = await api.updateMember(editing.id, payload);
        replaceMember(member);
        toast.success("Associato aggiornato.");
      } else {
        const { member } = await api.createMember(payload);
        setMembers((current) => [...current, member].sort((a, b) => a.name.localeCompare(b.name, "it")));
        toast.success("Associato registrato.");
      }
      setShowForm(false);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Salvataggio non riuscito.");
    } finally {
      setSaving(false);
    }
  }

  async function confirmArchive() {
    if (!deleting) return;
    try {
      const { member } = await api.deleteMember(deleting.id);
      if (showFormer) {
        replaceMember(member);
      } else {
        setMembers((current) => current.filter((item) => item.id !== member.id));
      }
      toast.success("Associato archiviato: lo trovi in «Cessati».");
      setDeleting(null);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Archiviazione non riuscita.");
    }
  }

  async function restoreMember(member: Member) {
    setRestoringId(member.id);
    try {
      const { member: restored } = await api.restoreMember(member.id);
      if (showFormer) {
        replaceMember(restored);
      } else {
        setMembers((current) => current.filter((item) => item.id !== restored.id));
      }
      toast.success("Associato ripristinato.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Ripristino non riuscito.");
    } finally {
      setRestoringId(null);
    }
  }

  function startAddCard() {
    setRemovingCardId(null);
    setAmountError(null);
    setFeeError(null);
    setCardDraft({ id: null, form: emptyCardForm() });
  }

  function startEditCard(card: MemberCard) {
    setRemovingCardId(null);
    setAmountError(null);
    setFeeError(null);
    setCardDraft({ id: card.id, form: cardFormFrom(card) });
  }

  function updateCardDraft(patch: Partial<CardForm>) {
    setAmountError(null);
    setFeeError(null);
    setCardDraft((current) => (current ? { ...current, form: { ...current.form, ...patch } } : current));
  }

  async function saveCard() {
    if (!editing || !cardDraft) return;

    const amount = readCents(cardDraft.form.amount, "Importo");
    const fee = readCents(cardDraft.form.fee, "Mora");
    setAmountError(amount.error);
    setFeeError(fee.error);
    if (amount.error || fee.error) return;

    const payload: CardInput = {
      type: cardDraft.form.type,
      tier: cardDraft.form.type === "ama" ? cardDraft.form.tier || null : null,
      cardNumber: cardDraft.form.cardNumber.trim() || null,
      issuedOn: cardDraft.form.issuedOn || null,
      expiresOn: cardDraft.form.expiresOn || null,
      amountCents: amount.cents,
      feeCents: fee.cents,
    };

    setSavingCard(true);
    try {
      const { member } = cardDraft.id
        ? await api.updateCard(editing.id, cardDraft.id, payload)
        : await api.addCard(editing.id, payload);
      setEditing(member);
      replaceMember(member);
      setCardDraft(null);
      // A created card advanced the numerator: the next quick fill must see it.
      void loadNumerators();
      toast.success(cardDraft.id ? "Tessera aggiornata." : "Tessera aggiunta.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Salvataggio tessera non riuscito.");
    } finally {
      setSavingCard(false);
    }
  }

  /** Fills the number with the numerator's next value; creating the card consumes it. */
  async function fillNextNumber() {
    if (!cardDraft) return;
    setFillingNumber(true);
    try {
      const { nextNumber } = await api.nextCardNumber(cardDraft.form.type);
      if (nextNumber === null) {
        toast.error("Nessun numeratore attivo per questo tipo di tessera.");
        await loadNumerators();
        return;
      }
      updateCardDraft({ cardNumber: String(nextNumber) });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Numero non disponibile.");
    } finally {
      setFillingNumber(false);
    }
  }

  async function removeCard(card: MemberCard) {
    if (!editing) return;
    setSavingCard(true);
    try {
      const { member } = await api.deleteCard(editing.id, card.id);
      setEditing(member);
      replaceMember(member);
      setRemovingCardId(null);
      toast.success("Tessera rimossa.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Rimozione non riuscita.");
    } finally {
      setSavingCard(false);
    }
  }

  return (
    <div className="grid gap-6">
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
          <InputGroup className="min-w-0 flex-1 sm:w-64 sm:flex-none">
            <InputGroupAddon>
              <Search />
            </InputGroupAddon>
            <InputGroupInput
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
            className="w-full"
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
            className="w-full"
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

      <Card className="gap-0 overflow-hidden py-0">
        <CardContent className="px-0">
          {loading ? (
            <div className="grid gap-2 p-4">
              <span className="sr-only">Caricamento…</span>
              {Array.from({ length: 6 }).map((_, index) => (
                <Skeleton key={index} className="h-12 w-full" />
              ))}
            </div>
          ) : visibleMembers.length === 0 ? (
            <Empty>
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <UserRound />
                </EmptyMedia>
                <EmptyTitle>
                  {members.length > 0
                    ? "Nessun associato con questo ruolo"
                    : query
                      ? "Nessun associato trovato"
                      : showFormer
                        ? "Nessun cessato"
                        : "Nessun associato registrato"}
                </EmptyTitle>
                <EmptyDescription>
                  {members.length > 0
                    ? "Scegli «Tutti i ruoli» per vedere l'elenco completo."
                    : query
                      ? "Prova con un altro nome, email o codice fiscale."
                      : showFormer
                        ? "Gli associati archiviati compaiono qui e si possono ripristinare."
                        : "Registra il primo associato per iniziare."}
                </EmptyDescription>
              </EmptyHeader>
              {members.length > 0 ? (
                <EmptyContent>
                  <Button size="sm" variant="outline" onClick={() => setRuoloFilter("")}>
                    Azzera il filtro
                  </Button>
                </EmptyContent>
              ) : (
                !query &&
                !showFormer && (
                  <EmptyContent>
                    <Button size="sm" onClick={openCreate}>
                      <Plus className="size-4" /> Aggiungi associato
                    </Button>
                  </EmptyContent>
                )
              )}
            </Empty>
          ) : (
            <>
              <div className="hidden md:block">
                <Table>
                  <TableHeader>
                    <TableRow className="hover:bg-transparent">
                      <TableHead className="pl-6">Associato</TableHead>
                      <TableHead>Ruolo</TableHead>
                      <TableHead className="whitespace-nowrap">{CARD_TYPE_LABELS[cardTypeView]}</TableHead>
                      <TableHead className="hidden lg:table-cell">Nascita</TableHead>
                      <TableHead className="w-24 pr-6 text-right">Azioni</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {visibleMembers.map((member) => (
                      <TableRow key={member.id}>
                        <TableCell className="pl-6 whitespace-normal">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-medium">{member.name}</span>
                            {member.deletedAt ? (
                              <Badge variant="outline">Cessato</Badge>
                            ) : (
                              <StatusBadge status={member.status} />
                            )}
                          </div>
                          <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
                            <span className="max-w-56 truncate">{contactLine(member) || "Nessun contatto"}</span>
                            <MissingHint fields={member.missingFields} />
                          </div>
                        </TableCell>
                        <TableCell>
                          <Badge variant="secondary" className="font-normal">
                            {RUOLO_LABELS[member.ruolo]}
                          </Badge>
                        </TableCell>
                        <TableCell>
                          <RenewalCell member={member} type={cardTypeView} />
                        </TableCell>
                        <TableCell className="hidden text-muted-foreground lg:table-cell">
                          {formatDay(member.birthDate)}
                        </TableCell>
                        <TableCell className="pr-6">
                          <MemberActions
                            member={member}
                            restoring={restoringId === member.id}
                            onEdit={() => openEdit(member)}
                            onDelete={() => setDeleting(member)}
                            onRestore={() => void restoreMember(member)}
                          />
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>

              <ul className="grid grid-cols-1 gap-3 p-4 md:hidden">
                {visibleMembers.map((member) => (
                  <li key={member.id} className="min-w-0 rounded-xl border p-4">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="font-medium break-words">{member.name}</p>
                          {member.deletedAt ? (
                            <Badge variant="outline">Cessato</Badge>
                          ) : (
                            <StatusBadge status={member.status} />
                          )}
                        </div>
                        <p className="mt-0.5 truncate text-sm text-muted-foreground">
                          {contactLine(member) || "Nessun contatto"}
                        </p>
                      </div>
                      <MemberActions
                        member={member}
                        restoring={restoringId === member.id}
                        onEdit={() => openEdit(member)}
                        onDelete={() => setDeleting(member)}
                        onRestore={() => void restoreMember(member)}
                      />
                    </div>
                    <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2 text-xs text-muted-foreground">
                      <Badge variant="secondary" className="font-normal">
                        {RUOLO_LABELS[member.ruolo]}
                      </Badge>
                      <RenewalCell member={member} type={cardTypeView} />
                      <span>{member.birthDate ? formatDay(member.birthDate) : "Nascita non indicata"}</span>
                      <MissingHint fields={member.missingFields} />
                    </div>
                  </li>
                ))}
              </ul>
            </>
          )}
        </CardContent>
      </Card>

      <p className="text-sm text-muted-foreground">
        Gli associati si possono registrare anche da ChatGPT o Claude collegati: vedi{" "}
        <span className="font-medium text-foreground">Connessioni AI</span>.
      </p>

      <Dialog
        open={showForm}
        onOpenChange={(open) => {
          setShowForm(open);
          if (!open) {
            setEditing(null);
            setCardDraft(null);
            setRemovingCardId(null);
          }
        }}
      >
        <DialogContent className="sm:max-w-2xl">
          <form onSubmit={save} className="grid gap-5">
            <DialogHeader>
              <DialogTitle>{editing ? "Modifica associato" : "Nuovo associato"}</DialogTitle>
              <DialogDescription>
                {editing
                  ? "Aggiorna i dati dell'associato. Le tessere si salvano subito, il resto con Salva."
                  : "Inserisci almeno il nome: gli altri dati si possono aggiungere in seguito."}
              </DialogDescription>
            </DialogHeader>

            <FieldGroup className="grid gap-4 sm:grid-cols-2">
              <h3 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase sm:col-span-2">
                Anagrafica
              </h3>

              <Field className="sm:col-span-2" data-invalid={nameError ? true : undefined}>
                <FieldLabel htmlFor="member-name">Nome e cognome</FieldLabel>
                <Input
                  id="member-name"
                  autoFocus
                  maxLength={80}
                  autoComplete="name"
                  aria-invalid={nameError ? true : undefined}
                  aria-describedby={nameError ? "member-name-error" : undefined}
                  value={form.name}
                  onChange={(event) => {
                    setNameError(null);
                    update("name", event.target.value);
                  }}
                  placeholder="Marco Bianchi"
                />
                {nameError && <FieldError id="member-name-error">{nameError}</FieldError>}
              </Field>

              <Field>
                <FieldLabel htmlFor="member-birth">Data di nascita</FieldLabel>
                <Input
                  id="member-birth"
                  type="date"
                  autoComplete="bday"
                  value={form.birthDate}
                  onChange={(event) => update("birthDate", event.target.value)}
                />
              </Field>

              <Field>
                <FieldLabel htmlFor="member-birth-place">Luogo di nascita</FieldLabel>
                <Input
                  id="member-birth-place"
                  maxLength={80}
                  value={form.birthPlace}
                  onChange={(event) => update("birthPlace", event.target.value)}
                  placeholder="Busto Arsizio"
                />
              </Field>

              <Field>
                <FieldLabel htmlFor="member-birth-province">Provincia</FieldLabel>
                <Input
                  id="member-birth-province"
                  maxLength={2}
                  className="uppercase"
                  value={form.birthProvince}
                  onChange={(event) => update("birthProvince", event.target.value)}
                  placeholder="VA"
                />
                <FieldDescription>Solo per l&apos;Italia</FieldDescription>
              </Field>

              <Field>
                <FieldLabel htmlFor="member-birth-country">Paese</FieldLabel>
                <Input
                  id="member-birth-country"
                  maxLength={40}
                  value={form.birthCountry}
                  onChange={(event) => update("birthCountry", event.target.value)}
                  placeholder="IT"
                />
                <FieldDescription>Sigla o nome, anche estero</FieldDescription>
              </Field>

              <Field className="sm:col-span-2">
                <FieldLabel htmlFor="member-fiscal">Codice fiscale</FieldLabel>
                <Input
                  id="member-fiscal"
                  maxLength={16}
                  className="uppercase placeholder:normal-case"
                  value={form.codiceFiscale}
                  onChange={(event) => update("codiceFiscale", event.target.value)}
                  placeholder="RSSMRA90D12F205X"
                />
                <FieldDescription>16 caratteri</FieldDescription>
              </Field>

              <Field>
                <FieldLabel htmlFor="member-email">Email</FieldLabel>
                <Input
                  id="member-email"
                  type="email"
                  autoComplete="email"
                  value={form.email}
                  onChange={(event) => update("email", event.target.value)}
                  placeholder="marco.bianchi@mail.it"
                />
              </Field>

              <Field>
                <FieldLabel htmlFor="member-phone">Telefono</FieldLabel>
                <Input
                  id="member-phone"
                  type="tel"
                  autoComplete="tel"
                  value={form.phone}
                  onChange={(event) => update("phone", event.target.value)}
                  placeholder="+39 333 1234567"
                />
              </Field>

              <h3 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase sm:col-span-2">
                Associazione
              </h3>

              <Field>
                <FieldLabel htmlFor="member-ruolo">Ruolo</FieldLabel>
                <NativeSelect
                  id="member-ruolo"
                  value={form.ruolo}
                  onChange={(event) => update("ruolo", event.target.value as Ruolo)}
                >
                  {RUOLI.map((value) => (
                    <option key={value} value={value}>
                      {RUOLO_LABELS[value]}
                    </option>
                  ))}
                </NativeSelect>
              </Field>

              <Field>
                <FieldLabel htmlFor="member-status">Stato</FieldLabel>
                <NativeSelect
                  id="member-status"
                  value={form.status}
                  onChange={(event) => update("status", event.target.value as MemberStatus)}
                >
                  {MEMBER_STATUSES.map((value) => (
                    <option key={value} value={value}>
                      {STATUS_LABELS[value]}
                    </option>
                  ))}
                </NativeSelect>
                <FieldDescription>I cessati non compaiono nell&apos;elenco</FieldDescription>
              </Field>

              <Field>
                <FieldLabel htmlFor="member-joined">Iscritto il</FieldLabel>
                <Input
                  id="member-joined"
                  type="date"
                  value={form.joinedAt}
                  onChange={(event) => update("joinedAt", event.target.value)}
                />
                <FieldDescription>Vuoto se non lo conosci</FieldDescription>
              </Field>

              <Field>
                <FieldLabel htmlFor="member-welcome">Email di benvenuto</FieldLabel>
                <Input
                  id="member-welcome"
                  type="date"
                  value={form.welcomeEmailSentAt}
                  onChange={(event) => update("welcomeEmailSentAt", event.target.value)}
                />
                <FieldDescription>Vuoto se non ancora inviata</FieldDescription>
              </Field>

              <Field className="sm:col-span-2">
                <FieldLabel htmlFor="member-whatsapp">Gruppo WhatsApp</FieldLabel>
                <label
                  htmlFor="member-whatsapp"
                  className="flex h-9 w-fit cursor-pointer items-center gap-2 rounded-md border border-input px-3 text-sm transition-colors hover:bg-accent/40"
                >
                  <Checkbox
                    id="member-whatsapp"
                    checked={form.whatsappGroup}
                    onCheckedChange={(checked) => update("whatsappGroup", checked === true)}
                  />
                  <span>{form.whatsappGroup ? "Aggiunto al gruppo" : "Non ancora aggiunto"}</span>
                </label>
              </Field>

              <h3 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase sm:col-span-2">
                Note
              </h3>

              <Field className="sm:col-span-2">
                <FieldLabel htmlFor="member-notes">Note</FieldLabel>
                <Textarea
                  id="member-notes"
                  maxLength={500}
                  rows={3}
                  value={form.notes}
                  onChange={(event) => update("notes", event.target.value)}
                  placeholder="Informazioni utili, per esempio il gruppo di allenamento."
                />
                <FieldDescription>
                  Non inserire dati sanitari o altre informazioni sensibili (GDPR).
                </FieldDescription>
              </Field>

              {editing && (
                <section className="grid gap-3 rounded-xl border bg-muted/30 p-3 sm:col-span-2 sm:p-4">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-sm font-medium">Tessere</p>
                      <p className="text-xs text-muted-foreground">
                        Lo storico resta: i rinnovi si aggiungono, non sostituiscono.
                      </p>
                    </div>
                    {!cardDraft && (
                      <Button type="button" variant="outline" size="sm" onClick={startAddCard}>
                        <Plus className="size-4" /> Aggiungi tessera
                      </Button>
                    )}
                  </div>

                  {editing.cards.length === 0 && !cardDraft ? (
                    <Empty className="p-4 md:p-6">
                      <EmptyHeader>
                        <EmptyTitle className="text-sm">Nessuna tessera registrata.</EmptyTitle>
                      </EmptyHeader>
                    </Empty>
                  ) : (
                    <ul className="grid gap-2">
                      {editing.cards.map((card) => (
                        <li key={card.id} className="rounded-lg border bg-card p-3">
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-2">
                                <p className="text-sm font-medium">{CARD_TYPE_LABELS[card.type]}</p>
                                {card.tier && (
                                  <Badge variant="secondary" className="font-normal">
                                    {CARD_TIER_LABELS[card.tier]}
                                  </Badge>
                                )}
                              </div>
                              <p className="mt-0.5 text-xs text-muted-foreground">
                                {[
                                  card.cardNumber ? `N. ${card.cardNumber}` : null,
                                  `scade il ${formatDay(card.expiresOn)}`,
                                ]
                                  .filter(Boolean)
                                  .join(" · ")}
                              </p>
                              <p className="mt-0.5 text-xs text-muted-foreground">
                                {[
                                  card.amountCents !== null ? `Importo ${formatEuro(card.amountCents)}` : null,
                                  card.feeCents !== null ? `Mora ${formatEuro(card.feeCents)}` : null,
                                ]
                                  .filter(Boolean)
                                  .join(" · ")}
                              </p>
                            </div>
                            <div className="flex shrink-0 items-center">
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                aria-label={`Modifica tessera ${CARD_TYPE_LABELS[card.type]}`}
                                onClick={() => startEditCard(card)}
                              >
                                <Pencil className="size-4" />
                              </Button>
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                aria-label={`Rimuovi tessera ${CARD_TYPE_LABELS[card.type]}`}
                                className="text-muted-foreground hover:text-destructive"
                                onClick={() => {
                                  setCardDraft(null);
                                  setRemovingCardId(card.id);
                                }}
                              >
                                <Trash2 className="size-4" />
                              </Button>
                            </div>
                          </div>

                          <AlertDialog
                            open={removingCardId === card.id}
                            onOpenChange={(open) => setRemovingCardId(open ? card.id : null)}
                          >
                            <AlertDialogContent>
                              <AlertDialogHeader>
                                <AlertDialogTitle>Rimuovere questa tessera?</AlertDialogTitle>
                                <AlertDialogDescription>
                                  {`${CARD_TYPE_LABELS[card.type]}${
                                    card.cardNumber ? ` N. ${card.cardNumber}` : ""
                                  } sparisce dallo storico dell'associato. Nel registro resta la traccia dell'operazione.`}
                                </AlertDialogDescription>
                              </AlertDialogHeader>
                              <AlertDialogFooter>
                                <AlertDialogCancel disabled={savingCard}>Annulla</AlertDialogCancel>
                                <AlertDialogAction
                                  variant="destructive"
                                  disabled={savingCard}
                                  onClick={(event) => {
                                    event.preventDefault();
                                    void removeCard(card);
                                  }}
                                >
                                  {savingCard && <Spinner />} Rimuovi
                                </AlertDialogAction>
                              </AlertDialogFooter>
                            </AlertDialogContent>
                          </AlertDialog>
                        </li>
                      ))}
                    </ul>
                  )}

                  {cardDraft && (
                    <FieldGroup className="grid gap-3 rounded-lg border bg-card p-3 sm:grid-cols-2">
                      <Field className="sm:col-span-2">
                        <FieldLabel htmlFor="card-type">Tipo</FieldLabel>
                        <NativeSelect
                          id="card-type"
                          value={cardDraft.form.type}
                          onChange={(event) => updateCardDraft({ type: event.target.value as CardType })}
                        >
                          {CARD_TYPES.map((value) => (
                            <option key={value} value={value}>
                              {CARD_TYPE_LABELS[value]}
                            </option>
                          ))}
                        </NativeSelect>
                      </Field>

                      {cardDraft.form.type === "ama" && (
                        <Field>
                          <FieldLabel htmlFor="card-tier">Livello</FieldLabel>
                          <NativeSelect
                            id="card-tier"
                            value={cardDraft.form.tier}
                            onChange={(event) => updateCardDraft({ tier: event.target.value as CardTier })}
                          >
                            <option value="">Scegli…</option>
                            {CARD_TIERS.map((value) => (
                              <option key={value} value={value}>
                                {CARD_TIER_LABELS[value]}
                              </option>
                            ))}
                          </NativeSelect>
                        </Field>
                      )}

                      <Field className="sm:col-span-2">
                        <FieldLabel htmlFor="card-number">Numero tessera</FieldLabel>
                        <div className="flex flex-wrap items-center gap-2">
                          <Input
                            id="card-number"
                            maxLength={40}
                            className="min-w-0 flex-1"
                            value={cardDraft.form.cardNumber}
                            onChange={(event) => updateCardDraft({ cardNumber: event.target.value })}
                            placeholder="2262905"
                          />
                          {hasActiveNumerator(cardDraft.form.type) && (
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              className="shrink-0"
                              aria-label="Compila con il prossimo numero del numeratore"
                              title="Compila con il prossimo numero del numeratore"
                              disabled={fillingNumber}
                              onClick={() => void fillNextNumber()}
                            >
                              {fillingNumber ? <Spinner /> : <Hash className="size-4" />}
                              Prossimo numero
                            </Button>
                          )}
                        </div>
                        {hasActiveNumerator(cardDraft.form.type) && (
                          <FieldDescription>
                            Il numeratore assegna il prossimo numero e avanza con la creazione della tessera.
                          </FieldDescription>
                        )}
                      </Field>

                      <Field>
                        <FieldLabel htmlFor="card-issued">Data di rilascio</FieldLabel>
                        <Input
                          id="card-issued"
                          type="date"
                          value={cardDraft.form.issuedOn}
                          onChange={(event) => updateCardDraft({ issuedOn: event.target.value })}
                        />
                      </Field>

                      <Field>
                        <FieldLabel htmlFor="card-expires">Data di scadenza</FieldLabel>
                        <Input
                          id="card-expires"
                          type="date"
                          value={cardDraft.form.expiresOn}
                          onChange={(event) => updateCardDraft({ expiresOn: event.target.value })}
                        />
                        <FieldDescription>Se vuota: 365 anni dal rilascio</FieldDescription>
                      </Field>

                      <Field data-invalid={amountError ? true : undefined}>
                        <FieldLabel htmlFor="card-amount">Importo (€)</FieldLabel>
                        <Input
                          id="card-amount"
                          inputMode="decimal"
                          aria-invalid={amountError ? true : undefined}
                          aria-describedby={amountError ? "card-amount-error" : undefined}
                          value={cardDraft.form.amount}
                          onChange={(event) => updateCardDraft({ amount: event.target.value })}
                          placeholder="25,00"
                        />
                        {amountError && <FieldError id="card-amount-error">{amountError}</FieldError>}
                      </Field>

                      <Field data-invalid={feeError ? true : undefined}>
                        <FieldLabel htmlFor="card-fee">Mora (€)</FieldLabel>
                        <Input
                          id="card-fee"
                          inputMode="decimal"
                          aria-invalid={feeError ? true : undefined}
                          aria-describedby={feeError ? "card-fee-error" : undefined}
                          value={cardDraft.form.fee}
                          onChange={(event) => updateCardDraft({ fee: event.target.value })}
                          placeholder="10,00"
                        />
                        {feeError ? (
                          <FieldError id="card-fee-error">{feeError}</FieldError>
                        ) : (
                          <FieldDescription>Al massimo una per rinnovo</FieldDescription>
                        )}
                      </Field>

                      <div className="flex flex-wrap justify-end gap-2 pt-1 sm:col-span-2">
                        <Button type="button" variant="ghost" onClick={() => setCardDraft(null)}>
                          Annulla
                        </Button>
                        <Button type="button" onClick={() => void saveCard()} disabled={savingCard}>
                          {savingCard && <Spinner />}
                          {cardDraft.id ? "Aggiorna tessera" : "Salva tessera"}
                        </Button>
                      </div>
                    </FieldGroup>
                  )}
                </section>
              )}

              {editing && <MemberServices memberId={editing.id} />}
            </FieldGroup>

            <DialogFooter>
              <Button type="button" variant="ghost" onClick={() => setShowForm(false)}>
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
