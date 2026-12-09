import { AlertCircle, Pencil, RotateCcw, Trash2 } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import type { Member } from "@/lib/api";
import { formatDay } from "@/lib/format";
import {
  COMPLETION_FIELD_LABELS,
  RENEWAL_STATE_LABELS,
  STATUS_LABELS,
  type CardType,
  type MemberStatus,
} from "@/lib/member-fields";
import { renewalOf } from "@/lib/member-rules";

export function StatusBadge({ status }: { status: MemberStatus }) {
  if (status === "active") return null;
  return <Badge variant={status === "suspended" ? "destructive" : "outline"}>{STATUS_LABELS[status]}</Badge>;
}

/** State and expiry of the member's cards of the type currently shown. */
export function RenewalCell({ member, type }: { member: Member; type: CardType }) {
  const renewal = renewalOf(member.cards, type);
  const variant =
    renewal.renewalState === "valid" ? "secondary" : renewal.renewalState === "expiring" ? "default" : "outline";
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <Badge variant={variant} className="font-normal">
        {RENEWAL_STATE_LABELS[renewal.renewalState]}
      </Badge>
      {renewal.validUntil && (
        <span className="text-xs text-muted-foreground">fino al {formatDay(renewal.validUntil)}</span>
      )}
    </div>
  );
}

export function MissingHint({ fields }: { fields: Member["missingFields"] }) {
  if (fields.length === 0) return null;
  const labels = fields.map((field) => COMPLETION_FIELD_LABELS[field]).join(", ");
  // Spelled out, not a tooltip: a phone cannot hover, and the list is the
  // whole point of the hint.
  return (
    <span className="text-xs text-muted-foreground">
      <AlertCircle className="mr-1 inline size-3 align-text-bottom" />
      {fields.length === 1 ? "1 dato mancante" : `${fields.length} dati mancanti`}: {labels}
    </span>
  );
}

export function MemberActions({
  member,
  restoring,
  onEdit,
  onDelete,
  onRestore,
}: {
  member: Member;
  restoring: boolean;
  onEdit: () => void;
  onDelete: () => void;
  onRestore: () => void;
}) {
  if (member.deletedAt) {
    return (
      <div className="flex shrink-0 items-center justify-end">
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-11 px-2.5 sm:px-3 md:h-8"
          aria-label={`Ripristina ${member.name}`}
          disabled={restoring}
          onClick={onRestore}
        >
          {restoring ? <Spinner /> : <RotateCcw className="size-4" />}
          <span className="hidden sm:inline">Ripristina</span>
        </Button>
      </div>
    );
  }

  return (
    <div className="flex shrink-0 items-center justify-end">
      <Button
        variant="ghost"
        size="icon"
        className="size-11 md:size-9"
        aria-label={`Modifica ${member.name}`}
        onClick={onEdit}
      >
        <Pencil className="size-4" />
      </Button>
      <Button
        variant="ghost"
        size="icon"
        aria-label={`Archivia ${member.name}`}
        className="size-11 text-muted-foreground hover:text-destructive md:size-9"
        onClick={onDelete}
      >
        <Trash2 className="size-4" />
      </Button>
    </div>
  );
}
