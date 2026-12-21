import * as CheckboxPrimitive from "@radix-ui/react-checkbox";
import { CheckIcon } from "lucide-react";
import type * as React from "react";

import { cn } from "@/lib/utils";

/**
 * Adapted from the registry: on a phone the button is a 44 px tap target while
 * the visible box stays 16 px, so a thumb can hit it. The inner span draws the
 * box and takes the focus ring; `md` and up the root is the box itself.
 */
function Checkbox({ className, ...props }: React.ComponentProps<typeof CheckboxPrimitive.Root>) {
  return (
    <CheckboxPrimitive.Root
      data-slot="checkbox"
      className={cn(
        "group peer inline-flex size-11 shrink-0 items-center justify-center rounded-md outline-none disabled:cursor-not-allowed disabled:opacity-50 md:size-4",
        className,
      )}
      {...props}
    >
      <span
        aria-hidden="true"
        className="flex size-4 items-center justify-center rounded-[4px] border border-input shadow-xs transition-shadow group-focus-visible:border-ring group-focus-visible:ring-[3px] group-focus-visible:ring-ring/50 group-aria-invalid:border-destructive group-aria-invalid:ring-destructive/20 group-data-[state=checked]:border-primary group-data-[state=checked]:bg-primary group-data-[state=checked]:text-primary-foreground dark:bg-input/30 dark:group-aria-invalid:ring-destructive/40 dark:group-data-[state=checked]:bg-primary"
      >
        <CheckboxPrimitive.Indicator
          data-slot="checkbox-indicator"
          className="flex items-center justify-center text-current transition-none"
        >
          <CheckIcon className="size-3.5" />
        </CheckboxPrimitive.Indicator>
      </span>
    </CheckboxPrimitive.Root>
  );
}

export { Checkbox };
