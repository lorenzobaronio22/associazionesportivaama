import { Spinner } from "@/components/ui/spinner";

/** Wait state for a route chunk, with or without the shell around it. */
export function PageFallback({ className }: { className?: string }) {
  return (
    <div
      className={
        className ??
        "flex min-h-svh items-center justify-center gap-2 text-sm text-muted-foreground"
      }
    >
      <Spinner />
      Caricamento…
    </div>
  );
}
