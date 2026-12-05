import { lazy, Suspense } from "react";
import { Navigate, Route, Routes, useLocation } from "react-router";

import { PageFallback } from "@/components/page-fallback";
import { Toaster } from "@/components/ui/sonner";
import { authClient } from "@/lib/auth-client";

// Every page is its own chunk, and so is the signed-in shell: the login screen
// should not download the members table, the sidebar or the account menu.
const AppShell = lazy(() => import("@/components/app-shell"));
const ConnectionsPage = lazy(() => import("@/pages/connections"));
const ConsentPage = lazy(() => import("@/pages/consent"));
const ForgotPasswordPage = lazy(() => import("@/pages/forgot-password"));
const LoginPage = lazy(() => import("@/pages/login"));
const MembersPage = lazy(() => import("@/pages/members"));
const NumeratorsPage = lazy(() => import("@/pages/numerators"));
const ResetPasswordPage = lazy(() => import("@/pages/reset-password"));
const ServicesPage = lazy(() => import("@/pages/services"));

export default function App() {
  return (
    <>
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
          {/* The root boundary covers this lazy component too: while the shell
              loads there is no shell to keep, so it can be a full-page wait. */}
          <Route
            element={
              <RequireSession>
                <AppShell />
              </RequireSession>
            }
          >
            <Route index element={<MembersPage />} />
            <Route path="/servizi" element={<ServicesPage />} />
            <Route path="/numeratori" element={<NumeratorsPage />} />
            <Route path="/connessioni" element={<ConnectionsPage />} />
          </Route>
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Suspense>
      <Toaster position="top-right" />
    </>
  );
}

function RequireSession({ children }: { children: React.ReactNode }) {
  const { data: session, isPending } = authClient.useSession();
  const location = useLocation();

  if (isPending) return <PageFallback />;

  if (!session) {
    const next = `${location.pathname}${location.search}`;
    return <Navigate to={`/login?next=${encodeURIComponent(next)}`} replace />;
  }

  return <>{children}</>;
}
