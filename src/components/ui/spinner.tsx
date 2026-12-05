import { Loader2Icon } from "lucide-react";
import type * as React from "react";

import { cn } from "@/lib/utils";

/**
 * The activity indicator. Next to text it stays decorative, so the sentence
 * alone is read; give it a `label` only when it is the whole message.
 */
function Spinner({
  className,
  label,
  ...props
}: React.ComponentProps<typeof Loader2Icon> & { label?: string }) {
  return (
    <Loader2Icon
      data-slot="spinner"
      role={label ? "status" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      className={cn("size-4 shrink-0 animate-spin motion-reduce:animate-none", className)}
      {...props}
    />
  );
}

export { Spinner };
