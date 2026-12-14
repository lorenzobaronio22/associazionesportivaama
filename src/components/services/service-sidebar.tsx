import { ChevronRight, History, RotateCcw } from "lucide-react";
import { useState } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { Service } from "@/lib/api";
import { SERVICE_CATEGORY_LABELS } from "@/lib/catalog-fields";

export interface ServiceSidebarProps {
  /** The catalogue: archived services are not in it. */
  services: Service[];
  archivedServices: Service[];
  /** The service whose detail is on screen; `null` until one is chosen. */
  selectedId: string | null;
  /** Active editions per service id. */
  editionCounts: Map<string, number>;
  onSelect: (service: Service) => void;
  /** Brings an archived service back; rows of active services ignore it. */
  onRestore: (service: Service) => void;
}

/**
 * The catalogue column: the archive toggle and the rows under it. Below `lg` a
 * row opens a screen, so it shows a chevron; on a wider screen the same row
 * marks the selection in place. An archived row is not a choice: it carries the
 * restore action instead. Only the user switches view: an empty catalogue never
 * does it for them.
 */
export function ServiceSidebar({
  services,
  archivedServices,
  selectedId,
  editionCounts,
  onSelect,
  onRestore,
}: ServiceSidebarProps) {
  const [showArchived, setShowArchived] = useState(false);
  const listed = showArchived ? archivedServices : services;

  return (
    <div>
      <div className="mb-2 flex items-center justify-between gap-2">
        <p className="text-xs text-muted-foreground">
          {listed.length === 1 ? "1 servizio" : `${listed.length} servizi`}
        </p>
        <Button
          type="button"
          variant={showArchived ? "secondary" : "ghost"}
          aria-pressed={showArchived}
          aria-label={showArchived ? "Nascondi i servizi archiviati" : "Mostra i servizi archiviati"}
          className="h-11 shrink-0 px-2.5 md:h-9"
          onClick={() => setShowArchived((value) => !value)}
        >
          <History className="size-4" /> Archiviati
        </Button>
      </div>

      <ul className="grid content-start gap-2">
        {listed.map((service) => {
          const active = service.id === selectedId;
          const count = editionCounts.get(service.id) ?? 0;

          if (service.deletedAt) {
            return (
              <li key={service.id}>
                <div className="flex w-full items-center gap-3 rounded-xl border bg-card p-3">
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center gap-2">
                      <span className="font-medium break-words">{service.name}</span>
                      <Badge variant="outline" className="font-normal">
                        Archiviato
                      </Badge>
                    </span>
                    <span className="mt-0.5 block text-xs text-muted-foreground">
                      {SERVICE_CATEGORY_LABELS[service.category]}
                    </span>
                  </span>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={`Ripristina ${service.name}`}
                    onClick={() => onRestore(service)}
                  >
                    <RotateCcw className="size-4" />
                  </Button>
                </div>
              </li>
            );
          }

          return (
            <li key={service.id}>
              <button
                type="button"
                onClick={() => onSelect(service)}
                aria-current={active ? "true" : undefined}
                className={`flex w-full items-center gap-3 rounded-xl border p-3 text-left transition-colors ${
                  active ? "border-primary/40 bg-accent" : "bg-card hover:bg-accent/50"
                }`}
              >
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-center gap-2">
                    <span className="font-medium break-words">{service.name}</span>
                    <Badge variant="secondary" className="font-normal">
                      {SERVICE_CATEGORY_LABELS[service.category]}
                    </Badge>
                  </span>
                  <span className="mt-0.5 block text-xs text-muted-foreground">
                    {count === 1 ? "1 edizione" : `${count} edizioni`}
                  </span>
                </span>
                <ChevronRight className="size-4 shrink-0 text-muted-foreground lg:hidden" />
              </button>
            </li>
          );
        })}
      </ul>

      {listed.length === 0 && (
        <p className="text-sm text-muted-foreground">
          {showArchived ? "Nessun servizio archiviato." : "Nessun servizio a catalogo."}
        </p>
      )}
    </div>
  );
}
