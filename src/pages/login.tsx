import { CircleAlert, Users } from "lucide-react";
import { useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { authClient } from "@/lib/auth-client";
import { normalizeEmail } from "../../worker/domain/member-rules";
import {
  isPasswordLongEnough,
  PASSWORD_MIN_LENGTH,
  PASSWORD_TOO_SHORT,
} from "../../worker/domain/password-rules";

/** The domain's own email rule, so the message under the input is the API's. */
function emailErrorOf(value: string): string | null {
  try {
    normalizeEmail(value);
    return null;
  } catch (error) {
    return error instanceof Error ? error.message : null;
  }
}

export default function LoginPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const next = searchParams.get("next") ?? "/";

  const [mode, setMode] = useState<"signin" | "signup">("signin");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [emailError, setEmailError] = useState<string | null>(null);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  /** What only the server can refuse (wrong password, unlisted address). */
  const [authError, setAuthError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();

    const missingEmail = email.trim() ? null : "Inserisci la tua email.";
    const emailProblem = missingEmail ?? emailErrorOf(email);
    const passwordProblem = !password
      ? "Inserisci la password."
      : mode === "signup" && !isPasswordLongEnough(password)
        ? PASSWORD_TOO_SHORT
        : null;

    setEmailError(emailProblem);
    setPasswordError(passwordProblem);
    setAuthError(null);
    if (emailProblem || passwordProblem) return;

    setPending(true);

    const result =
      mode === "signin"
        ? await authClient.signIn.email({ email, password })
        : await authClient.signUp.email({ email, password, name: name || email.split("@")[0] });

    setPending(false);

    if (result.error) {
      // Next to the fields, not in a corner: the user is looking at the form.
      setAuthError(result.error.message ?? "Controlla email e password e riprova.");
      return;
    }

    navigate(next, { replace: true });
  }

  function switchMode(next: "signin" | "signup") {
    setEmailError(null);
    setPasswordError(null);
    setAuthError(null);
    setMode(next);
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
          <CardHeader>
            <CardTitle>{mode === "signin" ? "Accedi" : "Crea il tuo account"}</CardTitle>
            <CardDescription>
              {mode === "signin"
                ? "Inserisci le credenziali per gestire gli associati."
                : "Solo gli indirizzi autorizzati possono registrarsi."}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSubmit} noValidate>
              {authError && (
                <Alert variant="destructive" className="mb-4">
                  <CircleAlert />
                  <AlertTitle>
                    {mode === "signin" ? "Accesso non riuscito" : "Registrazione non riuscita"}
                  </AlertTitle>
                  <AlertDescription>{authError}</AlertDescription>
                </Alert>
              )}
              <FieldGroup className="gap-4">
                {mode === "signup" && (
                  <Field>
                    <FieldLabel htmlFor="name">Nome</FieldLabel>
                    <Input
                      id="name"
                      autoComplete="name"
                      value={name}
                      onChange={(event) => setName(event.target.value)}
                      placeholder="Nome e cognome"
                    />
                  </Field>
                )}

                <Field data-invalid={emailError ? true : undefined}>
                  <FieldLabel htmlFor="email">Email</FieldLabel>
                  <Input
                    id="email"
                    type="email"
                    required
                    autoComplete="email"
                    aria-invalid={emailError ? true : undefined}
                    aria-describedby={emailError ? "login-email-error" : undefined}
                    value={email}
                    onChange={(event) => {
                      setEmailError(null);
                      setAuthError(null);
                      setEmail(event.target.value);
                    }}
                    placeholder="nome@esempio.it"
                  />
                  {emailError && (
                    <FieldError id="login-email-error">{emailError}</FieldError>
                  )}
                </Field>

                <Field data-invalid={passwordError ? true : undefined}>
                  <FieldLabel htmlFor="password">Password</FieldLabel>
                  <Input
                    id="password"
                    type="password"
                    required
                    minLength={PASSWORD_MIN_LENGTH}
                    autoComplete={mode === "signin" ? "current-password" : "new-password"}
                    aria-invalid={passwordError ? true : undefined}
                    aria-describedby={passwordError ? "login-password-error" : undefined}
                    value={password}
                    onChange={(event) => {
                      setPasswordError(null);
                      setAuthError(null);
                      setPassword(event.target.value);
                    }}
                    placeholder={`Almeno ${PASSWORD_MIN_LENGTH} caratteri`}
                  />
                  {passwordError && (
                    <FieldError id="login-password-error">{passwordError}</FieldError>
                  )}
                </Field>

                {mode === "signin" && (
                  <div className="-mt-1 flex justify-end">
                    <Link to="/password-dimenticata" className="text-sm font-medium text-primary hover:underline">
                      Password dimenticata?
                    </Link>
                  </div>
                )}

                <Button type="submit" disabled={pending} className="mt-2">
                  {pending && <Spinner />}
                  {mode === "signin" ? "Accedi" : "Registrati"}
                </Button>
              </FieldGroup>
            </form>

            <p className="mt-6 text-center text-sm text-muted-foreground">
              {mode === "signin" ? (
                <>
                  Prima volta qui?{" "}
                  <button type="button" className="font-medium text-primary hover:underline" onClick={() => switchMode("signup")}>
                    Crea un account
                  </button>
                </>
              ) : (
                <>
                  Hai già un account?{" "}
                  <button type="button" className="font-medium text-primary hover:underline" onClick={() => switchMode("signin")}>
                    Accedi
                  </button>
                </>
              )}
            </p>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
