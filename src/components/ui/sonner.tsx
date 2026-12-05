import { Toaster as Sonner, type ToasterProps } from "sonner";

/**
 * Toasts follow the app's tokens instead of Sonner's own palette, so a success
 * and an error read like the rest of the interface. Without a dark toggle there
 * is no theme to switch on, so the CSS variables alone decide the colours.
 */
function Toaster(props: ToasterProps) {
  return (
    <Sonner
      className="toaster group"
      toastOptions={{
        classNames: {
          toast:
            "group toast group-[.toaster]:rounded-lg group-[.toaster]:border-border group-[.toaster]:bg-popover group-[.toaster]:text-popover-foreground group-[.toaster]:shadow-lg",
          description: "group-[.toast]:text-muted-foreground",
          actionButton: "group-[.toast]:bg-primary group-[.toast]:text-primary-foreground",
          cancelButton: "group-[.toast]:bg-muted group-[.toast]:text-muted-foreground",
          error: "group-[.toaster]:border-destructive/40",
          success: "group-[.toaster]:border-primary/30",
        },
      }}
      {...props}
    />
  );
}

export { Toaster };
