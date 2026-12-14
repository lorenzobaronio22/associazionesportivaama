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
  /** The service to archive; `null` keeps the dialog closed. */
  service: Service | null;
  /** Editions still in the catalogue: archived ones do not block the archive. */
  activeEditionCount: number;
  onClose: () => void;
  /** Reloads the catalogue and clears the selection once the service is archived. */
  onArchived: () => Promise<void>;
}

/**
 * A service is archived, never removed: this is the confirmation, and the
 * restore goes through «Archiviati». An edition still in the catalogue keeps
 * the service in place, so the action waits until those are archived.
 */
export function DeleteServiceDialog({
  service,
  activeEditionCount,
  onClose,
  onArchived,
}: DeleteServiceDialogProps) {
  const [busy, setBusy] = useState(false);

  async function archive() {
    if (!service) return;
    setBusy(true);
    try {
      await api.deleteService(service.id);
      toast.success("Servizio archiviato: lo trovi in «Archiviati».");
      await onArchived();
    } catch (error) {
      toast.error(messageOf(error));
    } finally {
      setBusy(false);
    }
  }

  const blocked = activeEditionCount > 0;

  return (
    <AlertDialog open={service !== null} onOpenChange={(open) => !open && onClose()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Archiviare il servizio dal catalogo?</AlertDialogTitle>
          <AlertDialogDescription>
            {service &&
              (blocked
                ? `"${service.name}" ha ${
                    activeEditionCount === 1
                      ? "un'edizione non archiviata"
                      : `${activeEditionCount} edizioni non archiviate`
                  }: archivia prima quelle, poi il servizio può essere archiviato.`
                : `"${service.name}" non comparirà più nel catalogo, ma resta archiviato con le sue edizioni e puoi ripristinarlo da «Archiviati».`)}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={busy}>Annulla</AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            disabled={busy || blocked}
            onClick={(event) => {
              event.preventDefault();
              void archive();
            }}
          >
            {busy && <Spinner />} Archivia servizio
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
