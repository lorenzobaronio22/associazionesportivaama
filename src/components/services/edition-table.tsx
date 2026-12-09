import { Pencil, RotateCcw, Trash2 } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { EditionView } from "@/lib/api";
import { formatDay, formatEuro } from "@/lib/format";
import { ISSUER_LABELS } from "@/lib/catalog-fields";

export interface EditionTableProps {
  editions: EditionView[];
  emptyText: string;
  onRoster: (edition: EditionView) => void;
  onEdit: (edition: EditionView) => void;
  onDelete: (edition: EditionView) => void;
  onRestore: (edition: EditionView) => void;
}

/** One table for both tabs: an archived row only offers to come back. */
export function EditionTable({ editions, emptyText, onRoster, onEdit, onDelete, onRestore }: EditionTableProps) {
  if (editions.length === 0) {
    return <p className="px-4 py-10 text-center text-sm text-muted-foreground">{emptyText}</p>;
  }

  return (
    <div className="overflow-x-auto">
      <Table>
        <TableHeader>
          <TableRow className="hover:bg-transparent">
            <TableHead className="pl-4">Data</TableHead>
            <TableHead>Luogo</TableHead>
            <TableHead>Ente</TableHead>
            <TableHead>Prezzo</TableHead>
            <TableHead className="pr-4 text-right">Azioni</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {editions.map((edition) => (
            <TableRow key={edition.id} className={edition.deletedAt ? "opacity-60" : undefined}>
              <TableCell className="pl-4 whitespace-nowrap">
                {formatDay(edition.startsOn)}
                {edition.endsOn && edition.endsOn !== edition.startsOn && (
                  <span className="text-muted-foreground">
                    {" – "}
                    {formatDay(edition.endsOn)}
                  </span>
                )}
                {edition.deletedAt && (
                  <Badge variant="outline" className="ml-2">
                    Archiviata
                  </Badge>
                )}
              </TableCell>
              <TableCell className="whitespace-normal">{edition.location || "—"}</TableCell>
              <TableCell>{edition.issuer ? ISSUER_LABELS[edition.issuer] : "—"}</TableCell>
              <TableCell>{formatEuro(edition.priceCents)}</TableCell>
              <TableCell className="pr-4">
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
                        aria-label={`Elimina edizione del ${formatDay(edition.startsOn)}`}
                        className="text-muted-foreground hover:text-destructive"
                        onClick={() => onDelete(edition)}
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
  );
}
