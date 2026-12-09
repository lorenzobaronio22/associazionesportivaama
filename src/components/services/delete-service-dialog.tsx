import { useState } from "react";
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
import { Spinner } from "@/components/ui/spinner";
import { api, type Service } from "@/lib/api";
import { messageOf } from "@/lib/format";

export interface DeleteServiceDialogProps {
  /** The service to delete; `null` keeps the dialog closed. */
  service: Service | null;
  /** Editions already registered, archived ones included: they block deletion. */
  editionCount: number;
  onClose: () => void;
  /** Reloads the catalogue and clears the selection once the service is gone. */
  onDeleted: () => Promise<void>;
}

/**
 * A catalogue entry is deleted for real, so this is the only confirmation the
 * user gets; a service that still has editions is refused by the API.
 */
export function DeleteServiceDialog({
  service,
  editionCount,
  onClose,
  onDeleted,
}: DeleteServiceDialogProps) {
  const [busy, setBusy] = useState(false);

  async function remove() {
    if (!service) return;
    setBusy(true);
    try {
      await api.deleteService(service.id);
      toast.success("Servizio eliminato.");
      await onDeleted();
    } catch (error) {
      toast.error(messageOf(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <AlertDialog open={service !== null} onOpenChange={(open) => !open && onClose()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Eliminare il servizio dal catalogo?</AlertDialogTitle>
          <AlertDialogDescription>
            {service &&
              (editionCount > 0
                ? `"${service.name}" ha edizioni registrate, anche archiviate: il servizio si elimina solo dopo aver eliminato quelle.`
                : `"${service.name}" sparirà dal catalogo.`)}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={busy}>Annulla</AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            disabled={busy}
            onClick={(event) => {
              event.preventDefault();
              void remove();
            }}
          >
            {busy && <Spinner />} Elimina servizio
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
