import { ArrowLeft, MailCheck } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router";
import { toast } from "sonner";

import { AuthShell } from "@/components/auth-shell";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { emailFieldError } from "@/lib/auth-errors";
import { authClient } from "@/lib/auth-client";

/**
 * Asks Better Auth to mail a reset link. The reply is always the same, whether
 * or not the address has an account: anything else would turn this form into a
 * way to discover who is registered.
 */
export default function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [emailError, setEmailError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [sent, setSent] = useState(false);

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();

    const emailProblem = emailFieldError(email);
    setEmailError(emailProblem);
    if (emailProblem) return;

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
    <AuthShell>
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
              <form onSubmit={handleSubmit} noValidate>
                <FieldGroup className="gap-4">
                  <Field data-invalid={emailError ? true : undefined}>
                    <FieldLabel htmlFor="email">Email</FieldLabel>
                    <Input
                      id="email"
                      type="email"
                      required
                      autoComplete="email"
                      aria-invalid={emailError ? true : undefined}
                      aria-describedby={emailError ? "forgot-email-error" : undefined}
                      value={email}
                      onChange={(event) => {
                        setEmailError(null);
                        setEmail(event.target.value);
                      }}
                      placeholder="nome@esempio.it"
                    />
                    {emailError && <FieldError id="forgot-email-error">{emailError}</FieldError>}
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
    </AuthShell>
  );
}
