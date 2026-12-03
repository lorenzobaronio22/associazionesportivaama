import { CalendarDays, Hash, Loader2, Link2, LogOut, Users } from "lucide-react";
import { NavLink, Navigate, Route, Routes, useLocation } from "react-router";
import { Toaster } from "sonner";

import { Button } from "@/components/ui/button";
import { authClient } from "@/lib/auth-client";
import { cn } from "@/lib/utils";
import ConnectionsPage from "@/pages/connections";
import ConsentPage from "@/pages/consent";
import ForgotPasswordPage from "@/pages/forgot-password";
import LoginPage from "@/pages/login";
import MembersPage from "@/pages/members";
import NumeratorsPage from "@/pages/numerators";
import ResetPasswordPage from "@/pages/reset-password";
import ServicesPage from "@/pages/services";

export default function App() {
  return (
    <>
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route path="/password-dimenticata" element={<ForgotPasswordPage />} />
        <Route path="/reimposta-password" element={<ResetPasswordPage />} />
        <Route
          path="/consent"
          element={
            <RequireSession>
              <ConsentPage />
            </RequireSession>
          }
        />
        <Route
          path="/"
          element={
            <RequireSession>
              <AppShell>
                <MembersPage />
              </AppShell>
            </RequireSession>
          }
        />
        <Route
          path="/servizi"
          element={
            <RequireSession>
              <AppShell>
                <ServicesPage />
              </AppShell>
            </RequireSession>
          }
        />
        <Route
          path="/numeratori"
          element={
            <RequireSession>
              <AppShell>
                <NumeratorsPage />
              </AppShell>
            </RequireSession>
          }
        />
        <Route
          path="/connessioni"
          element={
            <RequireSession>
              <AppShell>
                <ConnectionsPage />
              </AppShell>
            </RequireSession>
          }
        />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
      <Toaster position="top-right" richColors />
    </>
  );
}

function RequireSession({ children }: { children: React.ReactNode }) {
  const { data: session, isPending } = authClient.useSession();
  const location = useLocation();

  if (isPending) {
    return (
      <div className="flex min-h-svh items-center justify-center text-muted-foreground">
        <Loader2 className="mr-2 size-4 animate-spin" /> Caricamento…
      </div>
    );
  }

  if (!session) {
    const next = `${location.pathname}${location.search}`;
    return <Navigate to={`/login?next=${encodeURIComponent(next)}`} replace />;
  }

  return <>{children}</>;
}

function AppShell({ children }: { children: React.ReactNode }) {
  const { data: session } = authClient.useSession();

  return (
    <div className="min-h-svh bg-background">
      <header className="border-b bg-card/60 backdrop-blur">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-x-6 gap-y-2 px-4 py-2.5 sm:h-16 sm:px-6 sm:py-0">
          <div className="flex items-center gap-3 sm:gap-6">
            <div className="flex items-center gap-2">
              <div className="grid size-8 place-items-center rounded-lg bg-primary text-primary-foreground">
                <Users className="size-4" />
              </div>
              <span className="font-semibold tracking-tight">IAM</span>
            </div>
            <nav className="flex items-center gap-1 text-sm">
              <NavItem to="/">Associati</NavItem>
              <NavItem to="/servizi">
                <CalendarDays className="size-4" /> Servizi
              </NavItem>
              <NavItem to="/numeratori">
                <Hash className="size-4" /> Numeratori
              </NavItem>
              <NavItem to="/connessioni">
                <Link2 className="size-4" /> Connessioni AI
              </NavItem>
            </nav>
          </div>
          <div className="flex items-center gap-3">
            <span className="hidden text-sm text-muted-foreground sm:inline">{session?.user.email}</span>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                void authClient.signOut();
              }}
            >
              <LogOut className="size-4" /> Esci
            </Button>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6 sm:py-10">{children}</main>
    </div>
  );
}

function NavItem({ to, children }: { to: string; children: React.ReactNode }) {
  return (
    <NavLink
      to={to}
      end={to === "/"}
      className={({ isActive }) =>
        cn(
          "inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium transition-colors",
          isActive ? "bg-accent text-accent-foreground" : "text-muted-foreground hover:text-foreground",
        )
      }
    >
      {children}
    </NavLink>
  );
}
