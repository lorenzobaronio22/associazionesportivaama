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
import { Spinner } from "@/components/ui/spinner";
import { api, type EditionView } from "@/lib/api";
import { formatDay, messageOf } from "@/lib/format";

export interface DeleteEditionDraft {
  edition: EditionView;
  /** Active registrations, the reason this second confirmation exists. */
  active: number;
}

export interface DeleteEditionDialogProps {
  draft: DeleteEditionDraft | null;
  onClose: () => void;
  /** Reloads the catalogue and drops the open roster when it was this edition. */
  onArchived: () => Promise<void>;
}

/**
 * Archiving an edition with active registrations cancels them first, which is
 * reversible but not one click. The count in the message is the confirmation.
 */
export function DeleteEditionDialog({ draft, onClose, onArchived }: DeleteEditionDialogProps) {
  const [busy, setBusy] = useState(false);

  async function archive() {
    if (!draft) return;
    setBusy(true);
    try {
      await api.deleteEdition(draft.edition.id, true);
      toast.success(
        draft.active === 1
          ? "Edizione archiviata: 1 iscrizione annullata."
          : `Edizione archiviata: ${draft.active} iscrizioni annullate.`,
      );
      await onArchived();
    } catch (error) {
      toast.error(messageOf(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={draft !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Annullare le iscrizioni e archiviare l&apos;edizione?</DialogTitle>
          <DialogDescription>
            {draft &&
              `${draft.edition.service.name} del ${formatDay(draft.edition.startsOn)} ha ${
                draft.active === 1 ? "1 iscritto attivo" : `${draft.active} iscritti attivi`
              }. Le iscrizioni saranno annullate e l'edizione archiviata: entrambe le operazioni sono reversibili.`}
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>
            Annulla
          </Button>
          <Button variant="destructive" onClick={() => void archive()} disabled={busy}>
            {busy && <Spinner />} Annulla iscrizioni e archivia
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
