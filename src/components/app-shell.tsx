import { CalendarDays, ChevronDownIcon, Hash, Link2, LogOut, Users } from "lucide-react";
import { Suspense, useEffect } from "react";
import { NavLink, Outlet, useLocation } from "react-router";

import { PageFallback } from "@/components/page-fallback";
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
import { TooltipProvider } from "@/components/ui/tooltip";
import { authClient } from "@/lib/auth-client";

/**
 * Lazy on purpose: the sidebar, the sheet, the dropdown menu and the tooltips
 * are for a signed-in session, so the login screen should not download them.
 * The shell stays mounted while a page chunk loads: only the content suspends.
 */
export default function AppShell() {
  return (
    <TooltipProvider>
      <SidebarProvider>
        <AppSidebar />
        <main className="flex min-w-0 flex-1 flex-col bg-background">
          <header className="flex h-14 shrink-0 items-center justify-between gap-2 border-b px-4 sm:px-6">
            <SidebarTrigger className="size-11 md:size-8" />
            <AccountMenu />
          </header>
          <div className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-6 sm:py-10">
            {/* A page chunk loads inside the shell, so only the content waits. */}
            <Suspense
              fallback={
                <PageFallback className="flex items-center justify-center gap-2 py-16 text-sm text-muted-foreground" />
              }
            >
              <Outlet />
            </Suspense>
          </div>
        </main>
      </SidebarProvider>
    </TooltipProvider>
  );
}

const NAV_ITEMS = [
  { to: "/", label: "Associati", icon: Users },
  { to: "/servizi", label: "Servizi", icon: CalendarDays },
  { to: "/numeratori", label: "Numeratori", icon: Hash },
  { to: "/connessioni", label: "Connessioni AI", icon: Link2 },
];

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
        <Button variant="ghost" size="sm" className="h-11 gap-2 px-2 md:h-8">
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
