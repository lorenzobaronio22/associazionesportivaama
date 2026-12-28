import { ShieldCheck } from "lucide-react";
import { useState } from "react";
import { useSearchParams } from "react-router";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { messageOf } from "@/lib/format";
import { API_ORIGIN } from "@/lib/api-origin";
import { signedOAuthQuery } from "@/lib/oauth-flow";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import { Spinner } from "@/components/ui/spinner";

const SCOPE_LABELS: Record<string, string> = {
  openid: "Identificare il tuo account",
  profile: "Leggere il tuo nome",
  email: "Leggere il tuo indirizzo email",
  offline_access: "Restare collegato nel tempo",
  "members:read": "Leggere l'elenco degli associati",
  "members:write": "Registrare, rinominare ed eliminare associati",
};

export default function ConsentPage() {
  const [searchParams] = useSearchParams();
  const [pending, setPending] = useState<"accept" | "deny" | null>(null);

  const clientId = searchParams.get("client_id") ?? "Assistente AI";
  const scope = searchParams.get("scope") ?? "";
  const scopes = scope.split(" ").filter(Boolean);

  async function decide(accept: boolean) {
    setPending(accept ? "accept" : "deny");
    try {
      const response = await fetch(`${API_ORIGIN}/api/auth/oauth2/consent`, {
        method: "POST",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          accept,
          scope,
          oauth_query: signedOAuthQuery(new URLSearchParams(window.location.search)),
        }),
      });

      const data = (await response.json().catch(() => null)) as { url?: string; message?: string } | null;
      if (!response.ok || !data?.url) {
        throw new Error(data?.message ?? "Autorizzazione non riuscita.");
      }

      window.location.assign(data.url);
    } catch (error) {
      setPending(null);
      toast.error(messageOf(error));
    }
  }

  return (
    <div className="grid min-h-svh place-items-center bg-background px-6 py-12">
      <Card className="w-full max-w-md">
        <CardHeader>
          <div className="mb-2 grid size-10 place-items-center rounded-lg bg-accent text-accent-foreground">
            <ShieldCheck className="size-5" />
          </div>
          <CardTitle>Autorizza l'assistente</CardTitle>
          <CardDescription>
            <span className="font-medium text-foreground break-all">{clientId}</span> chiede di accedere alla gestione
            degli associati.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4">
          <div className="grid gap-2">
            <p className="text-sm font-medium">Permessi richiesti</p>
            <ul className="grid gap-1.5 text-sm text-muted-foreground">
              {scopes.map((item) => (
                <li key={item} className="flex items-start gap-2">
                  <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-primary" />
                  {SCOPE_LABELS[item] ?? item}
                </li>
              ))}
            </ul>
          </div>

          <Separator />

          <p className="text-xs text-muted-foreground">
            Puoi revocare l'accesso in qualsiasi momento. Ogni modifica fatta dall'assistente viene registrata con il
            tuo nome.
          </p>

          <div className="grid gap-2">
            <Button onClick={() => decide(true)} disabled={pending !== null}>
              {pending === "accept" && <Spinner />}
              Autorizza
            </Button>
            <Button variant="ghost" onClick={() => decide(false)} disabled={pending !== null}>
              {pending === "deny" && <Spinner />}
              Nega accesso
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
