import { Pencil, RotateCcw, X } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Empty, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { Spinner } from "@/components/ui/spinner";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import type { ParticipationView } from "@/lib/api";
import { formatEuro } from "@/lib/format";
import {
  CONTRIBUTION_KIND_LABELS,
  VAT_UNDETERMINED_LABEL,
  vatRegimeLabel,
  type VatRegime,
} from "@/lib/catalog-fields";

/** The regime is a frozen decision, so the badge carries its reason. */
function VatBadge({ regime, basis }: { regime: VatRegime | null; basis: string | null }) {
  const variant = regime === null ? "outline" : regime === "taxable" ? "destructive" : "secondary";
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Badge variant={variant} className="font-normal">
          {vatRegimeLabel(regime)}
        </Badge>
      </TooltipTrigger>
      <TooltipContent>{basis ?? VAT_UNDETERMINED_LABEL}</TooltipContent>
    </Tooltip>
  );
}

export interface ParticipationListProps {
  participations: ParticipationView[];
  loading: boolean;
  onEdit: (participation: ParticipationView) => void;
  onToggle: (participation: ParticipationView) => void;
}

/** The roster of one edition: a cancelled row stays listed, muted. */
export function ParticipationList({ participations, loading, onEdit, onToggle }: ParticipationListProps) {
  if (loading) {
    return (
      <p className="flex items-center gap-2 py-6 text-sm text-muted-foreground">
        <Spinner /> Caricamento…
      </p>
    );
  }

  if (participations.length === 0) {
    return (
      <Empty className="p-4 md:p-6">
        <EmptyHeader>
          <EmptyTitle className="text-sm">Nessun iscritto a questa edizione.</EmptyTitle>
        </EmptyHeader>
      </Empty>
    );
  }

  return (
    <ul className="grid gap-2">
      {participations.map((participation) => (
        <li
          key={participation.id}
          className={`rounded-lg border bg-card p-3 ${participation.cancelledAt ? "opacity-60" : ""}`}
        >
          <div className="flex flex-wrap items-start justify-between gap-2">
            {/* `flex-1` keeps the two actions on the name's line; the badges
                and the meta line wrap inside the text instead. */}
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <p className="text-sm font-medium break-words">{participation.member.name}</p>
                {participation.cancelledAt && <Badge variant="outline">Annullata</Badge>}
                <Badge variant="secondary" className="font-normal">
                  {CONTRIBUTION_KIND_LABELS[participation.contributionKind]}
                </Badge>
                <VatBadge regime={participation.vatRegime} basis={participation.vatBasis} />
              </div>
              <p className="mt-1 text-xs text-muted-foreground">
                {formatEuro(participation.amountCents)} ·{" "}
                {participation.vatBasis ?? VAT_UNDETERMINED_LABEL}
              </p>
            </div>
            <div className="flex shrink-0 items-center">
              <Button
                variant="ghost"
                size="icon"
                aria-label={`Modifica iscrizione di ${participation.member.name}`}
                onClick={() => onEdit(participation)}
              >
                <Pencil className="size-4" />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                aria-label={
                  participation.cancelledAt
                    ? `Ripristina iscrizione di ${participation.member.name}`
                    : `Annulla iscrizione di ${participation.member.name}`
                }
                className="text-muted-foreground hover:text-destructive"
                onClick={() => onToggle(participation)}
              >
                {participation.cancelledAt ? <RotateCcw className="size-4" /> : <X className="size-4" />}
              </Button>
            </div>
          </div>
        </li>
      ))}
    </ul>
  );
}
