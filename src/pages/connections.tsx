import { Check, Copy, Sparkles } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { api, type Activity } from "@/lib/api";
import { formatDate, messageOf } from "@/lib/format";

function buildPrompt(appUrl: string): string {
  return `Voglio collegare questo server MCP remoto, che richiede l'autenticazione:
${appUrl}/mcp

Se non puoi aggiungerlo tu, spiegami passo passo, in modo semplice, come farlo e come verificare che funzioni.`;
}

export default function ConnectionsPage() {
  const [copied, setCopied] = useState(false);
  const [appUrl, setAppUrl] = useState<string | null>(null);
  const [activity, setActivity] = useState<Activity[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api
      .getConfig()
      .then(({ appUrl: url }) => setAppUrl(url))
      .catch((error: unknown) => toast.error(messageOf(error)));
    api
      .listActivity()
      .then(({ activity: list }) => setActivity(list))
      .catch((error: unknown) => toast.error(messageOf(error)))
      .finally(() => setLoading(false));
  }, []);

  const prompt = appUrl ? buildPrompt(appUrl) : "";

  async function copyPrompt() {
    try {
      await navigator.clipboard.writeText(prompt);
    } catch {
      toast.error("Copia non riuscita. Seleziona il testo e copialo a mano.");
      return;
    }
    setCopied(true);
    toast.success("Prompt copiato.");
    setTimeout(() => setCopied(false), 2000);
  }

  return (
    <div className="grid grid-cols-1 gap-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Connessioni AI</h1>
        <p className="text-sm text-muted-foreground">Collega un assistente AI per gestire gli associati.</p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Sparkles className="size-4 text-primary" /> Collega il tuo assistente
          </CardTitle>
          <CardDescription>
            Copia il prompt e incollalo nel tuo assistente. Consigliamo Claude (web o desktop), il più supportato;
            va bene anche qualsiasi altro assistente MCP.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4">
          <Textarea
            readOnly
            value={prompt}
            aria-label="Prompt per l'assistente"
            className="font-mono text-sm"
            onFocus={(event) => event.currentTarget.select()}
          />
          <div>
            <Button variant="secondary" onClick={copyPrompt} disabled={!appUrl}>
              {copied ? <Check className="size-4" /> : <Copy className="size-4" />}
              {copied ? "Copiato" : "Copia prompt"}
            </Button>
          </div>
        </CardContent>
      </Card>

      <Card className="gap-0 py-0">
        <CardHeader className="px-6 py-5">
          <CardTitle>Attività recente</CardTitle>
          <CardDescription>Ogni modifica, dal sito o da un assistente, resta tracciata.</CardDescription>
        </CardHeader>
        <CardContent className="px-0">
          {loading ? (
            <div className="grid gap-2 px-6 pb-6">
              <span className="sr-only">Caricamento…</span>
              {Array.from({ length: 4 }).map((_, index) => (
                <Skeleton key={index} className="h-10 w-full" />
              ))}
            </div>
          ) : activity.length === 0 ? (
            <p className="px-6 pb-6 text-sm text-muted-foreground">Nessuna attività registrata.</p>
          ) : (
            <ul className="flex flex-col">
              {activity.map((item) => (
                <li key={item.id} className="flex flex-col gap-1 border-t px-6 py-3 first:border-t-0">
                  <div className="flex items-baseline justify-between gap-3">
                    <span className="min-w-0 truncate text-sm font-medium">{item.actorLabel}</span>
                    <span className="shrink-0 text-xs whitespace-nowrap text-muted-foreground">
                      {formatDate(item.createdAt)}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant={item.source === "mcp" ? "default" : "outline"}>
                      {item.source === "mcp" ? "Assistente AI" : "Sito"}
                    </Badge>
                    <p className="min-w-0 text-sm break-words text-muted-foreground">
                      {item.detail ?? item.action}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
