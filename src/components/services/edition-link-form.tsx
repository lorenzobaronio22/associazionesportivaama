import { Button } from "@/components/ui/button";
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import {
  LINK_DESCRIPTION_MAX,
  LINK_NAME_MAX,
} from "@/lib/edition-link-rules";
import type { EditionLinkForm } from "@/lib/service-form";

export interface LinkErrors {
  name: string | null;
  description: string | null;
  url: string | null;
}

export interface EditionLinkFormProps {
  draft: EditionLinkForm;
  errors: LinkErrors;
  saving: boolean;
  onChange: (patch: Partial<EditionLinkForm>) => void;
  onCancel: () => void;
  onSave: () => void;
}

/** The add/edit link fields, with each validation error under its input. */
export function EditionLinkFields({
  draft,
  errors,
  saving,
  onChange,
  onCancel,
  onSave,
}: EditionLinkFormProps) {
  return (
    <FieldGroup className="grid gap-3 rounded-xl border bg-muted/30 p-3">
      <Field data-invalid={errors.name ? true : undefined}>
        <FieldLabel htmlFor="link-name">Nome</FieldLabel>
        <Input
          id="link-name"
          maxLength={LINK_NAME_MAX}
          aria-invalid={errors.name ? true : undefined}
          aria-describedby={errors.name ? "link-name-error" : undefined}
          value={draft.name}
          onChange={(event) => onChange({ name: event.target.value })}
          placeholder="Programma"
        />
        {errors.name && <FieldError id="link-name-error">{errors.name}</FieldError>}
      </Field>

      <Field data-invalid={errors.description ? true : undefined}>
        <FieldLabel htmlFor="link-description">Descrizione</FieldLabel>
        <Textarea
          id="link-description"
          rows={2}
          maxLength={LINK_DESCRIPTION_MAX}
          aria-invalid={errors.description ? true : undefined}
          aria-describedby={errors.description ? "link-description-error" : undefined}
          value={draft.description}
          onChange={(event) => onChange({ description: event.target.value })}
          placeholder="Cosa si trova a questo link"
        />
        {errors.description && (
          <FieldError id="link-description-error">{errors.description}</FieldError>
        )}
      </Field>

      <Field data-invalid={errors.url ? true : undefined}>
        <FieldLabel htmlFor="link-url">URL</FieldLabel>
        <Input
          id="link-url"
          type="url"
          inputMode="url"
          autoCapitalize="none"
          spellCheck={false}
          aria-invalid={errors.url ? true : undefined}
          aria-describedby={errors.url ? "link-url-error" : undefined}
          value={draft.url}
          onChange={(event) => onChange({ url: event.target.value })}
          placeholder="https://example.com/iscrizioni"
        />
        {errors.url ? (
          <FieldError id="link-url-error">{errors.url}</FieldError>
        ) : (
          <FieldDescription>Indirizzo http o https completo.</FieldDescription>
        )}
      </Field>

      <div className="flex flex-wrap justify-end gap-2">
        <Button type="button" variant="ghost" onClick={onCancel}>
          Annulla
        </Button>
        <Button type="button" onClick={onSave} disabled={saving}>
          {saving && <Spinner />}
          {draft.id ? "Aggiorna link" : "Salva link"}
        </Button>
      </div>
    </FieldGroup>
  );
}
