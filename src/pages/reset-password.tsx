import { ArrowRight, KeyRound, Loader2, TriangleAlert, Users } from "lucide-react";
import { useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { authClient } from "@/lib/auth-client";
import {
  isPasswordLongEnough,
  PASSWORD_MIN_LENGTH,
  PASSWORD_TOO_SHORT,
} from "../../worker/domain/password-rules";

/**
 * Landing page of the emailed link. Better Auth validates the token on
 * `/api/auth/reset-password/:token` and forwards here with `?token=…`, or with
 * `?error=INVALID_TOKEN` when the link is expired or already used.
 */
export default function ResetPasswordPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  // Read once: the token is removed from the address bar right after mount.
  const [token] = useState(() => searchParams.get("token"));
  const invalidToken = searchParams.get("error") === "INVALID_TOKEN" || !token;

  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [confirmationError, setConfirmationError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [done, setDone] = useState(false);

  // A token in the URL is a credential: it must not reach the Referer header of
  // anything the page loads, nor stay in the browser history.
  useEffect(() => {
    if (token) window.history.replaceState(null, "", window.location.pathname);
  }, [token]);

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();

    const tooShort = isPasswordLongEnough(password) ? null : PASSWORD_TOO_SHORT;
    const mismatch =
      tooShort || password === confirmation ? null : "Le due password non coincidono.";
    setPasswordError(tooShort);
    setConfirmationError(mismatch);
    if (tooShort || mismatch) return;

    setPending(true);
    const { error } = await authClient.resetPassword({ newPassword: password, token: token ?? "" });
    setPending(false);

    if (error) {
      // Only the server knows whether the link is spent: that stays a toast.
      toast.error(
        error.status === 400
          ? "Il link è scaduto o è già stato usato. Richiedine uno nuovo."
          : "Reimpostazione non riuscita. Riprova più tardi.",
      );
      return;
    }

    setDone(true);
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
          {invalidToken ? (
            <>
              <CardHeader>
                <div className="mb-2 grid size-10 place-items-center rounded-lg bg-accent text-accent-foreground">
                  <TriangleAlert className="size-5" />
                </div>
                <CardTitle>Link non valido</CardTitle>
                <CardDescription>
                  Il link è scaduto o è già stato usato. Richiedine uno nuovo: dura un'ora e funziona una sola volta.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <Button asChild className="w-full">
                  <Link to="/password-dimenticata">Richiedi un nuovo link</Link>
                </Button>
              </CardContent>
            </>
          ) : done ? (
            <>
              <CardHeader>
                <div className="mb-2 grid size-10 place-items-center rounded-lg bg-accent text-accent-foreground">
                  <KeyRound className="size-5" />
                </div>
                <CardTitle>Password aggiornata</CardTitle>
                <CardDescription>
                  Ora puoi accedere con la nuova password. Per sicurezza le sessioni aperte sono state chiuse.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <Button className="w-full" onClick={() => navigate("/login", { replace: true })}>
                  Accedi <ArrowRight className="size-4" />
                </Button>
              </CardContent>
            </>
          ) : (
            <>
              <CardHeader>
                <CardTitle>Scegli una nuova password</CardTitle>
                <CardDescription>
                  Almeno {PASSWORD_MIN_LENGTH} caratteri. Dopo il cambio dovrai accedere di nuovo.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <form onSubmit={handleSubmit} noValidate>
                  <FieldGroup className="gap-4">
                    <Field data-invalid={passwordError ? true : undefined}>
                      <FieldLabel htmlFor="password">Nuova password</FieldLabel>
                      <Input
                        id="password"
                        type="password"
                        required
                        minLength={PASSWORD_MIN_LENGTH}
                        autoComplete="new-password"
                        aria-invalid={passwordError ? true : undefined}
                        aria-describedby={passwordError ? "reset-password-error" : undefined}
                        value={password}
                        onChange={(event) => {
                          setPasswordError(null);
                          setPassword(event.target.value);
                        }}
                        placeholder={`Almeno ${PASSWORD_MIN_LENGTH} caratteri`}
                      />
                      {passwordError && (
                        <FieldDescription id="reset-password-error">{passwordError}</FieldDescription>
                      )}
                    </Field>

                    <Field data-invalid={confirmationError ? true : undefined}>
                      <FieldLabel htmlFor="confirmation">Ripeti la password</FieldLabel>
                      <Input
                        id="confirmation"
                        type="password"
                        required
                        minLength={PASSWORD_MIN_LENGTH}
                        autoComplete="new-password"
                        aria-invalid={confirmationError ? true : undefined}
                        aria-describedby={confirmationError ? "reset-confirmation-error" : undefined}
                        value={confirmation}
                        onChange={(event) => {
                          setConfirmationError(null);
                          setConfirmation(event.target.value);
                        }}
                        placeholder="Ripeti la password"
                      />
                      {confirmationError && (
                        <FieldDescription id="reset-confirmation-error">
                          {confirmationError}
                        </FieldDescription>
                      )}
                    </Field>

                    <Button type="submit" disabled={pending} className="mt-2">
                      {pending && <Loader2 className="size-4 animate-spin" />}
                      Imposta la password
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
