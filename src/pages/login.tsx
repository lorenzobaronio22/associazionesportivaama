import { Loader2, Users } from "lucide-react";
import { useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { authClient } from "@/lib/auth-client";

export default function LoginPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const next = searchParams.get("next") ?? "/";

  const [mode, setMode] = useState<"signin" | "signup">("signin");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [pending, setPending] = useState(false);

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setPending(true);

    const result =
      mode === "signin"
        ? await authClient.signIn.email({ email, password })
        : await authClient.signUp.email({ email, password, name: name || email.split("@")[0] });

    setPending(false);

    if (result.error) {
      toast.error(result.error.message ?? "Accesso non riuscito.");
      return;
    }

    navigate(next, { replace: true });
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
            <form className="grid gap-4" onSubmit={handleSubmit}>
              {mode === "signup" && (
                <div className="grid gap-2">
                  <Label htmlFor="name">Nome</Label>
                  <Input
                    id="name"
                    autoComplete="name"
                    value={name}
                    onChange={(event) => setName(event.target.value)}
                    placeholder="Nome e cognome"
                  />
                </div>
              )}

              <div className="grid gap-2">
                <Label htmlFor="email">Email</Label>
                <Input
                  id="email"
                  type="email"
                  required
                  autoComplete="email"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  placeholder="nome@esempio.it"
                />
              </div>

              <div className="grid gap-2">
                <Label htmlFor="password">Password</Label>
                <Input
                  id="password"
                  type="password"
                  required
                  minLength={8}
                  autoComplete={mode === "signin" ? "current-password" : "new-password"}
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  placeholder="Almeno 8 caratteri"
                />
              </div>

              {mode === "signin" && (
                <div className="-mt-1 flex justify-end">
                  <Link to="/password-dimenticata" className="text-sm font-medium text-primary hover:underline">
                    Password dimenticata?
                  </Link>
                </div>
              )}

              <Button type="submit" disabled={pending} className="mt-2">
                {pending && <Loader2 className="size-4 animate-spin" />}
                {mode === "signin" ? "Accedi" : "Registrati"}
              </Button>
            </form>

            <p className="mt-6 text-center text-sm text-muted-foreground">
              {mode === "signin" ? (
                <>
                  Prima volta qui?{" "}
                  <button type="button" className="font-medium text-primary hover:underline" onClick={() => setMode("signup")}>
                    Crea un account
                  </button>
                </>
              ) : (
                <>
                  Hai già un account?{" "}
                  <button type="button" className="font-medium text-primary hover:underline" onClick={() => setMode("signin")}>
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
