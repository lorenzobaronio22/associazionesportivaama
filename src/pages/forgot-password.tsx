import { ArrowLeft, MailCheck, Users } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { authClient } from "@/lib/auth-client";

/**
 * Asks Better Auth to mail a reset link. The reply is always the same, whether
 * or not the address has an account: anything else would turn this form into a
 * way to discover who is registered.
 */
export default function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [pending, setPending] = useState(false);
  const [sent, setSent] = useState(false);

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setPending(true);

    const { error } = await authClient.requestPasswordReset({
      email: email.trim(),
      redirectTo: `${window.location.origin}/reimposta-password`,
    });

    setPending(false);

    if (error) {
      toast.error(
        error.status === 429
          ? "Troppe richieste. Riprova tra qualche minuto."
          : "Invio non riuscito. Riprova più tardi.",
      );
      return;
    }

    setSent(true);
  }

  return (
    <div className="grid min-h-svh place-items-center bg-background px-6 py-12">
      <div className="w-full max-w-sm">
        <div className="mb-8 flex flex-col items-center gap-3 text-center">
          <div className="grid size-11 place-items-center rounded-xl bg-primary text-primary-foreground">
            <Users className="size-5" />
          </div>
          <div>
            <h1 className="text-xl font-semibold tracking-tight">Gestione associazione</h1>
            <p className="text-sm text-muted-foreground">Associati, iscrizioni e assistenti AI.</p>
          </div>
        </div>

        <Card>
          {sent ? (
            <>
              <CardHeader>
                <div className="mb-2 grid size-10 place-items-center rounded-lg bg-accent text-accent-foreground">
                  <MailCheck className="size-5" />
                </div>
                <CardTitle>Controlla la posta</CardTitle>
                <CardDescription>
                  Se l'indirizzo è registrato riceverai un'email con il link per reimpostare la password. Il link dura
                  un'ora e può essere usato una sola volta.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <Button asChild variant="outline" className="w-full">
                  <Link to="/login">
                    <ArrowLeft className="size-4" /> Torna all'accesso
                  </Link>
                </Button>
              </CardContent>
            </>
          ) : (
            <>
              <CardHeader>
                <CardTitle>Password dimenticata</CardTitle>
                <CardDescription>Ti inviamo un link per scegliere una nuova password.</CardDescription>
              </CardHeader>
              <CardContent>
                <form onSubmit={handleSubmit}>
                  <FieldGroup className="gap-4">
                    <Field>
                      <FieldLabel htmlFor="email">Email</FieldLabel>
                      <Input
                        id="email"
                        type="email"
                        required
                        autoComplete="email"
                        value={email}
                        onChange={(event) => setEmail(event.target.value)}
                        placeholder="nome@esempio.it"
                      />
                    </Field>

                    <Button type="submit" disabled={pending} className="mt-2">
                      {pending && <Spinner />}
                      Invia il link
                    </Button>
                  </FieldGroup>
                </form>

                <p className="mt-6 text-center text-sm text-muted-foreground">
                  <Link to="/login" className="font-medium text-primary hover:underline">
                    Torna all'accesso
                  </Link>
                </p>
              </CardContent>
            </>
          )}
        </Card>
      </div>
    </div>
  );
}
