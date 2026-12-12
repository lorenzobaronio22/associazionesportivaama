import { ChevronRight } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import type { Service } from "@/lib/api";
import { SERVICE_CATEGORY_LABELS } from "@/lib/catalog-fields";

export interface ServiceListProps {
  services: Service[];
  /** The service whose detail is on screen; `null` until one is chosen. */
  selectedId: string | null;
  /** Active editions per service id. */
  editionCounts: Map<string, number>;
  onSelect: (service: Service) => void;
}

/**
 * The catalogue as choices. Below `lg` a row opens a screen, so it shows a
 * chevron; on a wider screen the same row marks the selection in place.
 */
export function ServiceList({ services, selectedId, editionCounts, onSelect }: ServiceListProps) {
  return (
    <ul className="grid content-start gap-2">
      {services.map((service) => {
        const active = service.id === selectedId;
        const count = editionCounts.get(service.id) ?? 0;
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
  );
}
