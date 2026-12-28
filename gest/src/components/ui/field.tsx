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
 * `data-invalid` marks the field itself, so the label turns destructive with the
 * control; the control still needs `aria-invalid`, which is what its own styles
 * and assistive technology read. Point it at the message with
 * `aria-describedby` so the message is announced.
 */
function Field({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="field"
      role="group"
      className={cn("group/field flex flex-col gap-3 data-[invalid=true]:text-destructive", className)}
      {...props}
    />
  );
}

function FieldLabel(props: React.ComponentProps<typeof Label>) {
  return <Label data-slot="field-label" {...props} />;
}

/** A hint that stays muted, even when the field is invalid. */
function FieldDescription({ className, ...props }: React.ComponentProps<"p">) {
  return (
    <p
      data-slot="field-description"
      className={cn("text-xs leading-normal text-muted-foreground", className)}
      {...props}
    />
  );
}

/**
 * The field's message. It is announced (`role="alert"`) and reads as an error,
 * which a hint never should; the matching `Field` carries `data-invalid`.
 */
function FieldError({ className, children, ...props }: React.ComponentProps<"p">) {
  if (!children) return null;
  return (
    <p
      data-slot="field-error"
      role="alert"
      className={cn("text-xs leading-normal font-normal text-destructive", className)}
      {...props}
    >
      {children}
    </p>
  );
}

export { Field, FieldDescription, FieldError, FieldGroup, FieldLabel };
