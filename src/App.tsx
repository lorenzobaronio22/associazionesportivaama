import { CalendarDays, ChevronDownIcon, Hash, Link2, LogOut, Users } from "lucide-react";
import { lazy, Suspense, useEffect } from "react";
import { NavLink, Navigate, Route, Routes, useLocation } from "react-router";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Sidebar,
  SidebarContent,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarTrigger,
  useSidebar,
} from "@/components/ui/sidebar";
import { Toaster } from "@/components/ui/sonner";
import { Spinner } from "@/components/ui/spinner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { authClient } from "@/lib/auth-client";

// Each page is its own chunk: the login screen should not carry the members table.
const ConnectionsPage = lazy(() => import("@/pages/connections"));
const ConsentPage = lazy(() => import("@/pages/consent"));
const ForgotPasswordPage = lazy(() => import("@/pages/forgot-password"));
const LoginPage = lazy(() => import("@/pages/login"));
const MembersPage = lazy(() => import("@/pages/members"));
const NumeratorsPage = lazy(() => import("@/pages/numerators"));
const ResetPasswordPage = lazy(() => import("@/pages/reset-password"));
const ServicesPage = lazy(() => import("@/pages/services"));

const NAV_ITEMS = [
  { to: "/", label: "Associati", icon: Users },
  { to: "/servizi", label: "Servizi", icon: CalendarDays },
  { to: "/numeratori", label: "Numeratori", icon: Hash },
  { to: "/connessioni", label: "Connessioni AI", icon: Link2 },
];

function PageFallback() {
  return (
    <div className="flex min-h-svh items-center justify-center gap-2 text-sm text-muted-foreground">
      <Spinner />
      Caricamento…
    </div>
  );
}

export default function App() {
  return (
    <TooltipProvider>
      <Suspense fallback={<PageFallback />}>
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
      </Suspense>
      <Toaster position="top-right" />
    </TooltipProvider>
  );
}

function RequireSession({ children }: { children: React.ReactNode }) {
  const { data: session, isPending } = authClient.useSession();
  const location = useLocation();

  if (isPending) {
    return (
      <div className="flex min-h-svh items-center justify-center gap-2 text-muted-foreground">
        <Spinner />
        Caricamento…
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
  return (
    <SidebarProvider>
      <AppSidebar />
      <main className="flex min-w-0 flex-1 flex-col bg-background">
        <header className="flex h-14 shrink-0 items-center justify-between gap-2 border-b px-4 sm:px-6">
          <SidebarTrigger />
          <AccountMenu />
        </header>
        <div className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-6 sm:py-10">{children}</div>
      </main>
    </SidebarProvider>
  );
}

/** Navigation lives in the sidebar, so the pages keep the full width for tables. */
function AppSidebar() {
  const location = useLocation();
  const { setOpenMobile } = useSidebar();

  // Following a link from the mobile sheet should reveal the page it opened.
  useEffect(() => {
    setOpenMobile(false);
  }, [location.pathname, setOpenMobile]);

  return (
    <Sidebar>
      <div className="flex shrink-0 items-center gap-2 p-2">
        <div className="grid size-8 shrink-0 place-items-center rounded-lg bg-primary text-primary-foreground">
          <Users className="size-4" />
        </div>
        <span className="truncate font-semibold tracking-tight group-data-[collapsible=icon]:hidden">IAM</span>
      </div>
      <SidebarContent>
        <SidebarMenu>
          {NAV_ITEMS.map((item) => (
            <SidebarMenuItem key={item.to}>
              <SidebarMenuButton asChild isActive={location.pathname === item.to} tooltip={item.label}>
                <NavLink to={item.to} end>
                  <item.icon />
                  <span>{item.label}</span>
                </NavLink>
              </SidebarMenuButton>
            </SidebarMenuItem>
          ))}
        </SidebarMenu>
      </SidebarContent>
    </Sidebar>
  );
}

function AccountMenu() {
  const { data: session } = authClient.useSession();
  const email = session?.user.email ?? "";

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="sm" className="gap-2 px-2">
          <span className="grid size-7 place-items-center rounded-full bg-primary/10 text-xs font-semibold text-primary">
            {email.slice(0, 2).toUpperCase()}
          </span>
          <span className="hidden max-w-48 truncate font-normal sm:inline">{email}</span>
          <ChevronDownIcon className="size-4 opacity-60" />
          <span className="sr-only">Apri il menu dell&apos;account</span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-60">
        <DropdownMenuLabel className="font-normal">
          <span className="block text-xs text-muted-foreground">Accesso effettuato come</span>
          <span className="block truncate text-sm font-medium">{email}</span>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          variant="destructive"
          onSelect={() => {
            void authClient.signOut();
          }}
        >
          <LogOut className="size-4" /> Esci
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
