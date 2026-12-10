import { Users } from "lucide-react";

/**
 * The frame every signed-out page shares: the same centred column and brand
 * header, so login, the reset request and the reset form cannot drift apart.
 * The page passes its own card, which is what changes between them.
 */
export function AuthShell({ children }: { children: React.ReactNode }) {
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
        {children}
      </div>
    </div>
  );
}
