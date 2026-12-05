import { Hash, Loader2, Pencil, Plus, RotateCcw, Trash2 } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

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
import { api, type CardNumerator } from "@/lib/api";
import { CARD_TYPES, CARD_TYPE_LABELS, type CardType } from "@/lib/member-fields";

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : "Si è verificato un errore. Riprova.";
}

function Field({
  label,
  htmlFor,
  hint,
  children,
}: {
  label: string;
  htmlFor: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="grid gap-1.5">
      <Label htmlFor={htmlFor}>{label}</Label>
      {children}
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

interface NumeratorForm {
  id?: string;
  type: CardType;
  value: string;
}

export default function NumeratorsPage() {
  const [numerators, setNumerators] = useState<CardNumerator[]>([]);
  const [loading, setLoading] = useState(true);
  const [showArchived, setShowArchived] = useState(false);
  const [draft, setDraft] = useState<NumeratorForm | null>(null);
  const [archiving, setArchiving] = useState<CardNumerator | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const { numerators: list } = await api.listNumerators(true);
      setNumerators(list);
    } catch (error) {
      toast.error(messageOf(error));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  /** Card types that already have an active counter: they cannot get another. */
  const activeTypes = useMemo(
    () => new Set(numerators.filter((numerator) => !numerator.deletedAt).map((numerator) => numerator.cardType)),
    [numerators],
  );
  const archived = useMemo(() => numerators.filter((numerator) => numerator.deletedAt), [numerators]);
  const visible = useMemo(
    () => (showArchived ? numerators : numerators.filter((numerator) => !numerator.deletedAt)),
    [numerators, showArchived],
  );

  async function save() {
    if (!draft) return;
    setBusy(true);
    try {
      if (draft.id) {
        await api.updateNumerator(draft.id, { value: draft.value.trim() });
        toast.success("Numeratore aggiornato.");
      } else {
        await api.createNumerator({ type: draft.type, value: draft.value.trim() });
        toast.success("Numeratore creato.");
      }
      setDraft(null);
      await load();
    } catch (error) {
      toast.error(messageOf(error));
    } finally {
      setBusy(false);
    }
  }

  async function archive() {
    if (!archiving) return;
    setBusy(true);
    try {
      await api.deleteNumerator(archiving.id);
      toast.success("Numeratore archiviato.");
      setArchiving(null);
      await load();
    } catch (error) {
      toast.error(messageOf(error));
    } finally {
      setBusy(false);
    }
  }

  async function restore(numerator: CardNumerator) {
    try {
      await api.restoreNumerator(numerator.id);
      toast.success("Numeratore ripristinato.");
      await load();
    } catch (error) {
      toast.error(messageOf(error));
    }
  }

  return (
    <div className="grid gap-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Numeratori</h1>
          <p className="max-w-2xl text-sm text-muted-foreground">
            Un numeratore per tipo di tessera: dà il numero progressivo alla prossima tessera e avanza
            nella stessa operazione che la crea, così la serie non ha buchi. Il valore si può correggere
            a mano.
          </p>
        </div>
        <div className="flex items-center gap-2">
          {archived.length > 0 && (
            <Button variant="ghost" onClick={() => setShowArchived((value) => !value)}>
              {showArchived ? "Nascondi archiviati" : `Mostra archiviati (${archived.length})`}
            </Button>
          )}
          <Button
            onClick={() => {
              const free = CARD_TYPES.find((type) => !activeTypes.has(type)) ?? "ama";
              setDraft({ type: free, value: "1" });
            }}
            disabled={CARD_TYPES.every((type) => activeTypes.has(type))}
            title={
              CARD_TYPES.every((type) => activeTypes.has(type))
                ? "Ogni tipo di tessera ha già un numeratore attivo."
                : "Crea il numeratore di un tipo di tessera"
            }
          >
            <Plus className="size-4" /> Nuovo numeratore
          </Button>
        </div>
      </div>

      {loading ? (
        <div className="flex items-center justify-center gap-2 py-16 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin" /> Caricamento…
        </div>
      ) : visible.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center gap-3 px-6 py-16 text-center">
            <div className="grid size-10 place-items-center rounded-full bg-accent text-accent-foreground">
              <Hash className="size-5" />
            </div>
            <div>
              <p className="font-medium">Nessun numeratore attivo</p>
              <p className="text-sm text-muted-foreground">
                Creane uno per far assegnare il numero progressivo alle nuove tessere di quel tipo.
              </p>
            </div>
          </CardContent>
        </Card>
      ) : (
        <Card className="gap-0 overflow-hidden py-0">
          <CardContent className="px-0">
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow className="hover:bg-transparent">
                    <TableHead className="pl-4">Tipo di tessera</TableHead>
                    <TableHead>Prossimo numero</TableHead>
                    <TableHead>Stato</TableHead>
                    <TableHead className="pr-4 text-right">Azioni</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {visible.map((numerator) => (
                    <TableRow key={numerator.id} className={numerator.deletedAt ? "opacity-60" : undefined}>
                      <TableCell className="pl-4 whitespace-normal font-medium">
                        {CARD_TYPE_LABELS[numerator.cardType]}
                      </TableCell>
                      <TableCell className="text-lg font-semibold tabular-nums">
                        {numerator.nextValue}
                      </TableCell>
                      <TableCell>
                        <Badge variant={numerator.deletedAt ? "outline" : "secondary"} className="font-normal">
                          {numerator.deletedAt ? "Archiviato" : "Attivo"}
                        </Badge>
                      </TableCell>
                      <TableCell className="pr-4">
                        <div className="flex items-center justify-end gap-1">
                          {numerator.deletedAt ? (
                            <Button
                              size="sm"
                              variant="outline"
                              aria-label={`Ripristina il numeratore di ${CARD_TYPE_LABELS[numerator.cardType]}`}
                              onClick={() => void restore(numerator)}
                            >
                              <RotateCcw className="size-4" /> Ripristina
                            </Button>
                          ) : (
                            <>
                              <Button
                                variant="ghost"
                                size="icon"
                                aria-label={`Modifica il numeratore di ${CARD_TYPE_LABELS[numerator.cardType]}`}
                                onClick={() =>
                                  setDraft({
                                    id: numerator.id,
                                    type: numerator.cardType,
                                    value: String(numerator.nextValue),
                                  })
                                }
                              >
                                <Pencil className="size-4" />
                              </Button>
                              <Button
                                variant="ghost"
                                size="icon"
                                aria-label={`Archivia il numeratore di ${CARD_TYPE_LABELS[numerator.cardType]}`}
                                className="text-muted-foreground hover:text-destructive"
                                onClick={() => setArchiving(numerator)}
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
          </CardContent>
        </Card>
      )}

      <AlertDialog
        open={archiving !== null}
        onOpenChange={(open) => !open && setArchiving(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Archiviare il numeratore?</AlertDialogTitle>
            <AlertDialogDescription>
              {archiving &&
                `Numeratore di ${CARD_TYPE_LABELS[archiving.cardType]} (prossimo numero ${archiving.nextValue}). Il tipo resta libero per un nuovo numeratore e questo si può ripristinare.`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy}>Annulla</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              disabled={busy}
              onClick={(event) => {
                event.preventDefault();
                void archive();
              }}
            >
              {busy && <Loader2 className="size-4 animate-spin" />} Archivia
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <p className="text-sm text-muted-foreground">
        Un solo numeratore attivo per tipo di tessera. Se ne archivi uno, il tipo torna libero per
        crearne un altro; il ripristino è possibile solo finché nessun altro lo ha sostituito.
      </p>

      <Dialog open={draft !== null} onOpenChange={(open) => !open && setDraft(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{draft?.id ? "Modifica numeratore" : "Nuovo numeratore"}</DialogTitle>
            <DialogDescription>
              {draft?.id
                ? "Correggi il prossimo numero, per esempio dopo un errore di inserimento."
                : "Scegli il tipo di tessera e il primo numero da assegnare."}
            </DialogDescription>
          </DialogHeader>

          {draft && (
            <div className="grid gap-3">
              <Field
                label="Tipo di tessera"
                htmlFor="numerator-type"
                hint={draft.id ? undefined : "Il nome del numeratore è il tipo di tessera."}
              >
                <NativeSelect
                  id="numerator-type"
                  value={draft.type}
                  disabled={Boolean(draft.id)}
                  onChange={(event) => setDraft({ ...draft, type: event.target.value as CardType })}
                >
                  {CARD_TYPES.map((type) => (
                    <option key={type} value={type} disabled={!draft.id && activeTypes.has(type)}>
                      {CARD_TYPE_LABELS[type]}
                      {!draft.id && activeTypes.has(type) ? " — già attivo" : ""}
                    </option>
                  ))}
                </NativeSelect>
              </Field>

              <Field
                label={draft.id ? "Prossimo numero" : "Valore di partenza"}
                htmlFor="numerator-value"
                hint="Il numero che riceverà la prossima tessera; poi avanza di uno a ogni creazione."
              >
                <Input
                  id="numerator-value"
                  inputMode="numeric"
                  autoFocus
                  value={draft.value}
                  onChange={(event) => setDraft({ ...draft, value: event.target.value })}
                />
              </Field>
            </div>
          )}

          <DialogFooter>
            <Button variant="ghost" onClick={() => setDraft(null)}>
              Annulla
            </Button>
            <Button onClick={() => void save()} disabled={busy}>
              {busy && <Loader2 className="size-4 animate-spin" />} Salva
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
