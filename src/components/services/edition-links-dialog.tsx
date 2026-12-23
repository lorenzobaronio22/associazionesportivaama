import { ExternalLink, History, Pencil, Plus, RotateCcw, Trash2 } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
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
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Empty, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { Spinner } from "@/components/ui/spinner";
import { api, type EditionLink, type EditionLinkInput, type EditionView } from "@/lib/api";
import {
  normalizeLinkDescription,
  normalizeLinkName,
  normalizeLinkUrl,
} from "@/lib/edition-link-rules";
import { formatDay, messageOf, ruleMessage } from "@/lib/format";
import { EditionLinkFields, type LinkErrors } from "@/components/services/edition-link-form";
import {
  editionLinkFormFrom,
  emptyEditionLinkForm,
  type EditionLinkForm,
} from "@/lib/service-form";
import { cn } from "@/lib/utils";

export interface EditionLinksDialogProps {
  /** The edition whose links are open; `null` keeps the dialog closed. */
  edition: EditionView | null;
  onClose: () => void;
}

/**
 * One edition's web links: the list, the add/edit form and the archive/restore
 * actions. Links live outside the edition row, so an edition can carry any
 * number of them, including none.
 */
export function EditionLinksDialog({ edition, onClose }: EditionLinksDialogProps) {
  return (
    <Dialog open={edition !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Link — {edition?.service.name}</DialogTitle>
          <DialogDescription>
            {edition
              ? [
                  formatDay(edition.startsOn),
                  edition.title,
                  edition.location,
                ]
                  .filter(Boolean)
                  .join(" · ")
              : ""}
          </DialogDescription>
        </DialogHeader>
        {edition && <LinksBody key={edition.id} edition={edition} />}
      </DialogContent>
    </Dialog>
  );
}

const NO_ERRORS: LinkErrors = { name: null, description: null, url: null };

function LinksBody({ edition }: { edition: EditionView }) {
  const [links, setLinks] = useState<EditionLink[]>([]);
  const [loading, setLoading] = useState(true);
  const [showArchived, setShowArchived] = useState(false);
  const [draft, setDraft] = useState<EditionLinkForm | null>(null);
  const [errors, setErrors] = useState<LinkErrors>(NO_ERRORS);
  const [saving, setSaving] = useState(false);
  const [removingId, setRemovingId] = useState<string | null>(null);

  const fetchLinks = useCallback(async () => {
    const { links: list } = await api.listEditionLinks(edition.id, true);
    return list;
  }, [edition.id]);

  const refresh = useCallback(async () => {
    setLinks(await fetchLinks());
  }, [fetchLinks]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    fetchLinks()
      .then((list) => {
        if (active) setLinks(list);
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
  }, [fetchLinks]);

  const activeLinks = links.filter((link) => !link.deletedAt);
  const archivedLinks = links.filter((link) => link.deletedAt);
  const listed = showArchived ? archivedLinks : activeLinks;

  function startCreate() {
    setErrors(NO_ERRORS);
    setDraft(emptyEditionLinkForm());
    setShowArchived(false);
  }

  function startEdit(link: EditionLink) {
    setErrors(NO_ERRORS);
    setDraft(editionLinkFormFrom(link));
  }

  function updateDraft(patch: Partial<EditionLinkForm>) {
    setErrors(NO_ERRORS);
    setDraft((current) => (current ? { ...current, ...patch } : current));
  }

  async function save() {
    if (!draft) return;
    const nextErrors: LinkErrors = {
      name: ruleMessage(() => normalizeLinkName(draft.name)),
      description: ruleMessage(() => normalizeLinkDescription(draft.description)),
      url: ruleMessage(() => normalizeLinkUrl(draft.url)),
    };
    setErrors(nextErrors);
    if (nextErrors.name || nextErrors.description || nextErrors.url) return;

    const payload: EditionLinkInput = {
      name: draft.name,
      description: draft.description,
      url: draft.url,
    };

    setSaving(true);
    try {
      if (draft.id) await api.updateEditionLink(draft.id, payload);
      else await api.createEditionLink(edition.id, payload);
      toast.success(draft.id ? "Link aggiornato." : "Link aggiunto.");
      setDraft(null);
      await refresh();
    } catch (error) {
      toast.error(messageOf(error));
    } finally {
      setSaving(false);
    }
  }

  async function remove(link: EditionLink) {
    setSaving(true);
    try {
      await api.deleteEditionLink(link.id);
      setRemovingId(null);
      toast.success("Link archiviato: lo trovi in «Archiviati».");
      await refresh();
    } catch (error) {
      toast.error(messageOf(error));
    } finally {
      setSaving(false);
    }
  }

  async function restore(link: EditionLink) {
    setSaving(true);
    try {
      await api.restoreEditionLink(link.id);
      toast.success("Link ripristinato.");
      await refresh();
    } catch (error) {
      toast.error(messageOf(error));
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-muted-foreground">
          {activeLinks.length === 1 ? "1 link" : `${activeLinks.length} link`}
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            size="sm"
            variant={showArchived ? "secondary" : "ghost"}
            aria-pressed={showArchived}
            aria-label={showArchived ? "Nascondi i link archiviati" : "Mostra i link archiviati"}
            onClick={() => setShowArchived((value) => !value)}
          >
            <History className="size-4" /> Archiviati
          </Button>
          {!draft && (
            <Button type="button" size="sm" variant="outline" onClick={startCreate}>
              <Plus className="size-4" /> Aggiungi link
            </Button>
          )}
        </div>
      </div>

      {draft && (
        <EditionLinkFields
          draft={draft}
          errors={errors}
          saving={saving}
          onChange={updateDraft}
          onCancel={() => setDraft(null)}
          onSave={() => void save()}
        />
      )}

      {loading ? (
        <p className="flex items-center gap-2 py-6 text-sm text-muted-foreground">
          <Spinner /> Caricamento…
        </p>
      ) : listed.length === 0 ? (
        <Empty className="p-4 md:p-6">
          <EmptyHeader>
            <EmptyTitle className="text-sm">
              {showArchived ? "Nessun link archiviato." : "Nessun link per questa edizione."}
            </EmptyTitle>
          </EmptyHeader>
        </Empty>
      ) : (
        <ul className="grid gap-2">
          {listed.map((link) => (
            <li
              key={link.id}
              className={cn("rounded-lg border bg-card p-3", link.deletedAt && "opacity-60")}
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-sm font-medium break-words">{link.name}</p>
                    {link.deletedAt && <Badge variant="outline">Archiviato</Badge>}
                  </div>
                  {link.description && (
                    <p className="mt-0.5 text-sm text-muted-foreground break-words">
                      {link.description}
                    </p>
                  )}
                  <a
                    href={link.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="mt-1 inline-flex max-w-full items-center gap-1 text-xs text-primary underline underline-offset-4 break-all"
                  >
                    {link.url}
                    <ExternalLink className="size-3 shrink-0" />
                  </a>
                </div>
                <div className="flex shrink-0 items-center">
                  {link.deletedAt ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      aria-label={`Ripristina link ${link.name}`}
                      disabled={saving}
                      onClick={() => void restore(link)}
                    >
                      <RotateCcw className="size-4" /> Ripristina
                    </Button>
                  ) : (
                    <>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        aria-label={`Modifica link ${link.name}`}
                        onClick={() => startEdit(link)}
                      >
                        <Pencil className="size-4" />
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        aria-label={`Archivia link ${link.name}`}
                        className="text-muted-foreground hover:text-destructive"
                        onClick={() => {
                          setDraft(null);
                          setRemovingId(link.id);
                        }}
                      >
                        <Trash2 className="size-4" />
                      </Button>
                    </>
                  )}
                </div>
              </div>

              <AlertDialog
                open={removingId === link.id}
                onOpenChange={(open) => setRemovingId(open ? link.id : null)}
              >
                <AlertDialogContent>
                  <AlertDialogHeader>
                    <AlertDialogTitle>Archiviare questo link?</AlertDialogTitle>
                    <AlertDialogDescription>
                      {`"${link.name}" sparisce dai link attivi dell'edizione, ma resta recuperabile in «Archiviati».`}
                    </AlertDialogDescription>
                  </AlertDialogHeader>
                  <AlertDialogFooter>
                    <AlertDialogCancel disabled={saving}>Annulla</AlertDialogCancel>
                    <AlertDialogAction
                      variant="destructive"
                      disabled={saving}
                      onClick={(event) => {
                        event.preventDefault();
                        void remove(link);
                      }}
                    >
                      {saving && <Spinner />} Archivia
                    </AlertDialogAction>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
