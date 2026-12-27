import { Link2, Pencil, RotateCcw, Trash2 } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { EditionView } from "@/lib/api";
import { formatDay, formatEuro } from "@/lib/format";
import { ISSUER_LABELS } from "@/lib/catalog-fields";
import { cn } from "@/lib/utils";

export interface EditionListProps {
  editions: EditionView[];
  emptyText: string;
  onRoster: (edition: EditionView) => void;
  onLinks: (edition: EditionView) => void;
  onEdit: (edition: EditionView) => void;
  onDelete: (edition: EditionView) => void;
  onRestore: (edition: EditionView) => void;
}

/**
 * One list for both tabs: an archived row only offers to come back. A row is
 * the same markup at every width — the date leads, the details follow on a
 * muted line — so a phone wraps it instead of scrolling a table sideways.
 */
export function EditionList({
  editions,
  emptyText,
  onRoster,
  onLinks,
  onEdit,
  onDelete,
  onRestore,
}: EditionListProps) {
  if (editions.length === 0) {
    return <p className="px-4 py-10 text-center text-sm text-muted-foreground">{emptyText}</p>;
  }

  return (
    <ul className="flex flex-col">
      {editions.map((edition) => (
        <li
          key={edition.id}
          className={cn(
            "flex flex-wrap items-start justify-between gap-3 border-t px-4 py-3 first:border-t-0",
            edition.deletedAt && "opacity-60",
          )}
        >
          <div className="min-w-0 flex-1">
            <p className="flex flex-wrap items-center gap-2 font-medium">
              <span className="whitespace-nowrap">
                {formatDay(edition.startsOn)}
                {edition.endsOn && edition.endsOn !== edition.startsOn && (
                  <span className="font-normal text-muted-foreground">
                    {" – "}
                    {formatDay(edition.endsOn)}
                  </span>
                )}
              </span>
              <span className="text-sm font-normal text-muted-foreground">
                {formatEuro(edition.priceCents)}
              </span>
              {edition.deletedAt && <Badge variant="outline">Archiviata</Badge>}
            </p>
            {edition.title && (
              <p className="mt-0.5 text-sm break-words">{edition.title}</p>
            )}
            <p className="mt-0.5 text-xs text-muted-foreground">
              {[edition.location, edition.issuer ? ISSUER_LABELS[edition.issuer] : null]
                .filter(Boolean)
                .join(" · ") || "—"}
            </p>
          </div>
          <div className="flex items-center justify-end gap-1">
            {edition.deletedAt ? (
              <Button
                size="sm"
                variant="outline"
                aria-label={`Ripristina edizione del ${formatDay(edition.startsOn)}`}
                onClick={() => onRestore(edition)}
              >
                <RotateCcw className="size-4" /> Ripristina
              </Button>
            ) : (
              <>
                <Button
                  size="sm"
                  variant="outline"
                  aria-label={`Link dell'edizione del ${formatDay(edition.startsOn)}`}
                  onClick={() => onLinks(edition)}
                >
                  <Link2 className="size-4" /> Link
                </Button>
                <Button size="sm" variant="outline" onClick={() => onRoster(edition)}>
                  Iscritti
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={`Modifica edizione del ${formatDay(edition.startsOn)}`}
                  onClick={() => onEdit(edition)}
                >
                  <Pencil className="size-4" />
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={`Archivia edizione del ${formatDay(edition.startsOn)}`}
                  className="text-muted-foreground hover:text-destructive"
                  onClick={() => onDelete(edition)}
                >
                  <Trash2 className="size-4" />
                </Button>
              </>
            )}
          </div>
        </li>
      ))}
    </ul>
  );
}
