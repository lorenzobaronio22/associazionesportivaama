import type * as React from "react";

import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";

/** Groups the fields of one form section. */
function FieldGroup({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div data-slot="field-group" className={cn("flex w-full flex-col gap-4", className)} {...props} />
  );
}

/**
 * A labelled form field.
 *
 * `data-invalid` marks the field itself, so the label and the description turn
 * destructive with the control; the control still needs `aria-invalid`, which is
 * what its own styles and assistive technology read. Point it at the message
 * with `aria-describedby` so the message is announced.
 */
function Field({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="field"
      role="group"
      className={cn(
        "group/field flex flex-col gap-3 data-[invalid=true]:text-destructive",
        className,
      )}
      {...props}
    />
  );
}

function FieldLabel(props: React.ComponentProps<typeof Label>) {
  return <Label data-slot="field-label" {...props} />;
}

/** A hint, or the field's message: an invalid field makes it destructive. */
function FieldDescription({ className, ...props }: React.ComponentProps<"p">) {
  return (
    <p
      data-slot="field-description"
      className={cn(
        "text-xs leading-normal text-muted-foreground group-data-[invalid=true]/field:text-destructive",
        className,
      )}
      {...props}
    />
  );
}

export { Field, FieldDescription, FieldGroup, FieldLabel };
