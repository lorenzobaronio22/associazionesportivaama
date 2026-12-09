import { Plus, UserRound } from "lucide-react";

import {
  MemberActions,
  MissingHint,
  RenewalCell,
  StatusBadge,
} from "@/components/members/member-cells";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { Member } from "@/lib/api";
import { formatDay } from "@/lib/format";
import { CARD_TYPE_LABELS, RUOLO_LABELS, type CardType } from "@/lib/member-fields";
import { contactLine } from "@/lib/member-form";

export interface MemberListProps {
  /** The members to show, already filtered by role. */
  members: Member[];
  /** Every loaded member, so the empty state can tell "no match" from "none yet". */
  totalCount: number;
  loading: boolean;
  query: string;
  showFormer: boolean;
  cardTypeView: CardType;
  restoringId: string | null;
  onEdit: (member: Member) => void;
  onDelete: (member: Member) => void;
  onRestore: (member: Member) => void;
  onClearRoleFilter: () => void;
  onCreate: () => void;
}

/** The register itself: a table on wide screens, one card per member on narrow ones. */
export function MemberList({
  members,
  totalCount,
  loading,
  query,
  showFormer,
  cardTypeView,
  restoringId,
  onEdit,
  onDelete,
  onRestore,
  onClearRoleFilter,
  onCreate,
}: MemberListProps) {
  return (
    <Card className="gap-0 overflow-hidden py-0">
      <CardContent className="px-0">
        {loading ? (
          <div className="grid gap-2 p-4">
            <span className="sr-only">Caricamento…</span>
            {Array.from({ length: 6 }).map((_, index) => (
              <Skeleton key={index} className="h-12 w-full" />
            ))}
          </div>
        ) : members.length === 0 ? (
          <Empty>
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <UserRound />
              </EmptyMedia>
              <EmptyTitle>
                {totalCount > 0
                  ? "Nessun associato con questo ruolo"
                  : query
                    ? "Nessun associato trovato"
                    : showFormer
                      ? "Nessun cessato"
                      : "Nessun associato registrato"}
              </EmptyTitle>
              <EmptyDescription>
                {totalCount > 0
                  ? "Scegli «Tutti i ruoli» per vedere l'elenco completo."
                  : query
                    ? "Prova con un altro nome, email o codice fiscale."
                    : showFormer
                      ? "Gli associati archiviati compaiono qui e si possono ripristinare."
                      : "Registra il primo associato per iniziare."}
              </EmptyDescription>
            </EmptyHeader>
            {totalCount > 0 ? (
              <EmptyContent>
                <Button size="sm" variant="outline" onClick={onClearRoleFilter}>
                  Azzera il filtro
                </Button>
              </EmptyContent>
            ) : (
              !query &&
              !showFormer && (
                <EmptyContent>
                  <Button size="sm" onClick={onCreate}>
                    <Plus className="size-4" /> Aggiungi associato
                  </Button>
                </EmptyContent>
              )
            )}
          </Empty>
        ) : (
          <>
            <div className="hidden md:block">
              <Table>
                <TableHeader>
                  <TableRow className="hover:bg-transparent">
                    <TableHead className="pl-6">Associato</TableHead>
                    <TableHead>Ruolo</TableHead>
                    <TableHead className="whitespace-nowrap">{CARD_TYPE_LABELS[cardTypeView]}</TableHead>
                    <TableHead className="hidden lg:table-cell">Nascita</TableHead>
                    <TableHead className="w-24 pr-6 text-right">Azioni</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {members.map((member) => (
                    <TableRow key={member.id}>
                      <TableCell className="pl-6 whitespace-normal">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-medium">{member.name}</span>
                          {member.deletedAt ? (
                            <Badge variant="outline">Cessato</Badge>
                          ) : (
                            <StatusBadge status={member.status} />
                          )}
                        </div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
                          <span className="max-w-56 truncate">
                            {contactLine(member) || "Nessun contatto"}
                          </span>
                          <MissingHint fields={member.missingFields} />
                        </div>
                      </TableCell>
                      <TableCell>
                        <Badge variant="secondary" className="font-normal">
                          {RUOLO_LABELS[member.ruolo]}
                        </Badge>
                      </TableCell>
                      <TableCell>
                        <RenewalCell member={member} type={cardTypeView} />
                      </TableCell>
                      <TableCell className="hidden text-muted-foreground lg:table-cell">
                        {formatDay(member.birthDate)}
                      </TableCell>
                      <TableCell className="pr-6">
                        <MemberActions
                          member={member}
                          restoring={restoringId === member.id}
                          onEdit={() => onEdit(member)}
                          onDelete={() => onDelete(member)}
                          onRestore={() => onRestore(member)}
                        />
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>

            <ul className="grid grid-cols-1 gap-3 p-4 md:hidden">
              {members.map((member) => (
                <li key={member.id} className="min-w-0 rounded-xl border p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="font-medium break-words">{member.name}</p>
                        {member.deletedAt ? (
                          <Badge variant="outline">Cessato</Badge>
                        ) : (
                          <StatusBadge status={member.status} />
                        )}
                      </div>
                      <p className="mt-0.5 truncate text-sm text-muted-foreground">
                        {contactLine(member) || "Nessun contatto"}
                      </p>
                    </div>
                    <MemberActions
                      member={member}
                      restoring={restoringId === member.id}
                      onEdit={() => onEdit(member)}
                      onDelete={() => onDelete(member)}
                      onRestore={() => onRestore(member)}
                    />
                  </div>
                  <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2 text-xs text-muted-foreground">
                    <Badge variant="secondary" className="font-normal">
                      {RUOLO_LABELS[member.ruolo]}
                    </Badge>
                    <RenewalCell member={member} type={cardTypeView} />
                    <span>{member.birthDate ? formatDay(member.birthDate) : "Nascita non indicata"}</span>
                    <MissingHint fields={member.missingFields} />
                  </div>
                </li>
              ))}
            </ul>
          </>
        )}
      </CardContent>
    </Card>
  );
}
