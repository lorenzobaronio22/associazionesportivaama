import { Bot, Check, Copy, Sparkles } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from "@/components/ui/input-group";
import { Separator } from "@/components/ui/separator";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { api, formatDate, type Activity } from "@/lib/api";

export default function ConnectionsPage() {
  const endpoint = `${window.location.origin}/mcp`;
  const [copied, setCopied] = useState(false);
  const [activity, setActivity] = useState<Activity[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api
      .listActivity()
      .then(({ activity: list }) => setActivity(list))
      .catch((error: unknown) => toast.error(error instanceof Error ? error.message : "Impossibile caricare le attività."))
      .finally(() => setLoading(false));
  }, []);

  async function copyEndpoint() {
    await navigator.clipboard.writeText(endpoint);
    setCopied(true);
    toast.success("Indirizzo copiato.");
    setTimeout(() => setCopied(false), 2000);
  }

  return (
    <div className="grid gap-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Connessioni AI</h1>
        <p className="text-sm text-muted-foreground">
          Collega ChatGPT o Claude e gestisci gli associati parlando in italiano.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Sparkles className="size-4 text-primary" /> Indirizzo del server MCP
          </CardTitle>
          <CardDescription>
            Incollalo come connettore personalizzato nell'assistente. L'accesso avviene con OAuth: l'assistente
            aprirà questa app per farti confermare i permessi.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4">
          <InputGroup>
            <InputGroupInput
              readOnly
              value={endpoint}
              aria-label="Indirizzo del server MCP"
              className="font-mono text-sm"
              onFocus={(event) => event.currentTarget.select()}
            />
            <InputGroupAddon align="inline-end">
              <InputGroupButton variant="secondary" onClick={copyEndpoint}>
                {copied ? <Check /> : <Copy />}
                {copied ? "Copiato" : "Copia"}
              </InputGroupButton>
            </InputGroupAddon>
          </InputGroup>

          <Separator />

          <div className="grid gap-3 text-sm">
            <div className="flex items-start gap-3">
              <Badge variant="secondary" className="mt-0.5">
                1
              </Badge>
              <p>
                <span className="font-medium">ChatGPT</span> · Impostazioni → Connettori → Nuovo connettore, incolla
                l'indirizzo e scegli autenticazione OAuth.
              </p>
            </div>
            <div className="flex items-start gap-3">
              <Badge variant="secondary" className="mt-0.5">
                2
              </Badge>
              <p>
                <span className="font-medium">Claude</span> · Impostazioni → Connettori → Aggiungi connettore
                personalizzato, incolla l'indirizzo.
              </p>
            </div>
            <div className="flex items-start gap-3">
              <Badge variant="secondary" className="mt-0.5">
                3
              </Badge>
              <p>
                Conferma i permessi nella schermata che si apre: <span className="font-medium">lettura</span> per
                consultare gli associati, <span className="font-medium">scrittura</span> per registrarli o modificarli.
              </p>
            </div>
          </div>

          <div className="rounded-lg border border-dashed p-3 text-sm text-muted-foreground">
            <Bot className="mr-2 inline size-4" />
            Esempi: «quanti associati abbiamo?», «registra Marco Bianchi, nato il 12/04/1990, email
            marco.bianchi@mail.it», «aggiungi il telefono a Marco Bianchi», «chi ha dati mancanti?».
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
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead className="pl-6">Quando</TableHead>
                  <TableHead>Chi</TableHead>
                  <TableHead>Origine</TableHead>
                  <TableHead className="pr-6">Dettaglio</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {activity.map((item) => (
                  <TableRow key={item.id}>
                    <TableCell className="pl-6 whitespace-nowrap text-muted-foreground">{formatDate(item.createdAt)}</TableCell>
                    <TableCell className="max-w-48 truncate">{item.actorLabel}</TableCell>
                    <TableCell>
                      <Badge variant={item.source === "mcp" ? "default" : "outline"}>
                        {item.source === "mcp" ? "Assistente AI" : "Sito"}
                      </Badge>
                    </TableCell>
                    <TableCell className="max-w-72 truncate text-muted-foreground">{item.detail ?? item.action}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
