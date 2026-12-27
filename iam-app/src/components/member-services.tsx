import { CircleAlert } from "lucide-react";
import { useEffect, useState } from "react";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Empty, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { Spinner } from "@/components/ui/spinner";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { api, type ParticipationView } from "@/lib/api";
import { formatDay, formatEuro } from "@/lib/format";
import { CONTRIBUTION_KIND_LABELS, vatRegimeLabel } from "@/lib/catalog-fields";

/**
 * The member's service history, read from the participation aggregate. It is a
 * separate request on purpose: the member endpoint carries the register, not
 * every edition the person ever attended.
 */
export function MemberServices({ memberId }: { memberId: string }) {
  const [items, setItems] = useState<ParticipationView[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setFailed(false);
    api
      .listMemberParticipations(memberId)
      .then((result) => {
        if (active) setItems(result.participations);
      })
      .catch(() => {
        if (active) setFailed(true);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [memberId]);

  return (
    <section className="grid gap-2 rounded-xl border bg-muted/30 p-3 sm:col-span-2 sm:p-4">
      <div>
        <p className="text-sm font-medium">Servizi</p>
        <p className="text-xs text-muted-foreground">
          Edizioni a cui l'associato è iscritto, con importo e regime IVA.
        </p>
      </div>

      {loading ? (
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <Spinner /> Caricamento…
        </p>
      ) : failed ? (
        <Alert>
          <CircleAlert />
          <AlertTitle>Storico non disponibile</AlertTitle>
          <AlertDescription>
            Non è stato possibile leggere lo storico servizi. Chiudi e riapri la scheda per riprovare.
          </AlertDescription>
        </Alert>
      ) : items.length === 0 ? (
        <Empty className="p-4 md:p-6">
          <EmptyHeader>
            <EmptyTitle className="text-sm">Nessun servizio registrato.</EmptyTitle>
          </EmptyHeader>
        </Empty>
      ) : (
        <ul className="grid gap-2">
          {items.map((item) => (
            <li key={item.id} className="rounded-lg border bg-card p-3">
              <div className="flex flex-wrap items-center gap-2">
                <p className="text-sm font-medium break-words">{item.service.name}</p>
                <span className="text-xs text-muted-foreground">
                  {formatDay(item.edition.startsOn)}
                </span>
                <Badge variant="secondary" className="font-normal">
                  {CONTRIBUTION_KIND_LABELS[item.contributionKind]}
                </Badge>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Badge variant={item.vatRegime === null ? "outline" : "secondary"} className="font-normal">
                      {vatRegimeLabel(item.vatRegime)}
                    </Badge>
                  </TooltipTrigger>
                  <TooltipContent>{item.vatBasis ?? "Regime IVA non determinato."}</TooltipContent>
                </Tooltip>
                {item.cancelledAt && <Badge variant="outline">Annullata</Badge>}
              </div>
              <p className="mt-1 text-xs text-muted-foreground">
                {formatEuro(item.amountCents)}
                {item.edition.location ? ` · ${item.edition.location}` : ""}
              </p>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
