import { Checkbox } from "@/components/ui/checkbox";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import {
  MEMBER_STATUSES,
  RUOLI,
  RUOLO_LABELS,
  STATUS_LABELS,
  type MemberStatus,
  type Ruolo,
} from "@/lib/member-fields";
import type { MemberForm } from "@/lib/member-form";

export interface MemberFormFieldsProps {
  form: MemberForm;
  /** Shown under the name input, where the control can point at it. */
  nameError: string | null;
  /** Shown under the email input, where the control can point at it. */
  emailError: string | null;
  onChange: <K extends keyof MemberForm>(key: K, value: MemberForm[K]) => void;
}

/** The member's own attributes, in the order the editor lays them out. */
export function MemberFormFields({ form, nameError, emailError, onChange }: MemberFormFieldsProps) {
  return (
    <>
      <h3 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase sm:col-span-2">
        Anagrafica
      </h3>

      <Field className="sm:col-span-2" data-invalid={nameError ? true : undefined}>
        <FieldLabel htmlFor="member-name">Nome e cognome</FieldLabel>
        <Input
          id="member-name"
          autoFocus
          maxLength={80}
          autoComplete="name"
          aria-invalid={nameError ? true : undefined}
          aria-describedby={nameError ? "member-name-error" : undefined}
          value={form.name}
          onChange={(event) => onChange("name", event.target.value)}
          placeholder="Marco Bianchi"
        />
        {nameError && <FieldError id="member-name-error">{nameError}</FieldError>}
      </Field>

      <Field>
        <FieldLabel htmlFor="member-birth">Data di nascita</FieldLabel>
        <Input
          id="member-birth"
          type="date"
          autoComplete="bday"
          value={form.birthDate}
          onChange={(event) => onChange("birthDate", event.target.value)}
        />
      </Field>

      <Field>
        <FieldLabel htmlFor="member-birth-place">Luogo di nascita</FieldLabel>
        <Input
          id="member-birth-place"
          maxLength={80}
          value={form.birthPlace}
          onChange={(event) => onChange("birthPlace", event.target.value)}
          placeholder="Busto Arsizio"
        />
      </Field>

      <Field>
        <FieldLabel htmlFor="member-birth-province">Provincia</FieldLabel>
        <Input
          id="member-birth-province"
          maxLength={2}
          className="uppercase"
          value={form.birthProvince}
          onChange={(event) => onChange("birthProvince", event.target.value)}
          placeholder="VA"
        />
        <FieldDescription>Solo per l&apos;Italia</FieldDescription>
      </Field>

      <Field>
        <FieldLabel htmlFor="member-birth-country">Paese</FieldLabel>
        <Input
          id="member-birth-country"
          maxLength={40}
          value={form.birthCountry}
          onChange={(event) => onChange("birthCountry", event.target.value)}
          placeholder="IT"
        />
        <FieldDescription>Sigla o nome, anche estero</FieldDescription>
      </Field>

      <Field className="sm:col-span-2">
        <FieldLabel htmlFor="member-fiscal">Codice fiscale</FieldLabel>
        <Input
          id="member-fiscal"
          maxLength={16}
          className="uppercase placeholder:normal-case"
          value={form.codiceFiscale}
          onChange={(event) => onChange("codiceFiscale", event.target.value)}
          placeholder="RSSMRA90D12F205X"
        />
        <FieldDescription>16 caratteri</FieldDescription>
      </Field>

      <Field data-invalid={emailError ? true : undefined}>
        <FieldLabel htmlFor="member-email">Email</FieldLabel>
        <Input
          id="member-email"
          type="email"
          autoComplete="email"
          aria-invalid={emailError ? true : undefined}
          aria-describedby={emailError ? "member-email-error" : undefined}
          value={form.email}
          onChange={(event) => onChange("email", event.target.value)}
          placeholder="marco.bianchi@mail.it"
        />
        {emailError && <FieldError id="member-email-error">{emailError}</FieldError>}
      </Field>

      <Field>
        <FieldLabel htmlFor="member-phone">Telefono</FieldLabel>
        <Input
          id="member-phone"
          type="tel"
          autoComplete="tel"
          value={form.phone}
          onChange={(event) => onChange("phone", event.target.value)}
          placeholder="+39 333 1234567"
        />
      </Field>

      <h3 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase sm:col-span-2">
        Associazione
      </h3>

      <Field>
        <FieldLabel htmlFor="member-ruolo">Ruolo</FieldLabel>
        <NativeSelect
          id="member-ruolo"
          value={form.ruolo}
          onChange={(event) => onChange("ruolo", event.target.value as Ruolo)}
        >
          {RUOLI.map((value) => (
            <option key={value} value={value}>
              {RUOLO_LABELS[value]}
            </option>
          ))}
        </NativeSelect>
      </Field>

      <Field>
        <FieldLabel htmlFor="member-status">Stato</FieldLabel>
        <NativeSelect
          id="member-status"
          value={form.status}
          onChange={(event) => onChange("status", event.target.value as MemberStatus)}
        >
          {MEMBER_STATUSES.map((value) => (
            <option key={value} value={value}>
              {STATUS_LABELS[value]}
            </option>
          ))}
        </NativeSelect>
        <FieldDescription>I cessati non compaiono nell&apos;elenco</FieldDescription>
      </Field>

      <Field>
        <FieldLabel htmlFor="member-joined">Iscritto il</FieldLabel>
        <Input
          id="member-joined"
          type="date"
          value={form.joinedAt}
          onChange={(event) => onChange("joinedAt", event.target.value)}
        />
        <FieldDescription>Vuoto se non lo conosci</FieldDescription>
      </Field>

      <Field>
        <FieldLabel htmlFor="member-welcome">Email di benvenuto</FieldLabel>
        <Input
          id="member-welcome"
          type="date"
          value={form.welcomeEmailSentAt}
          onChange={(event) => onChange("welcomeEmailSentAt", event.target.value)}
        />
        <FieldDescription>Vuoto se non ancora inviata</FieldDescription>
      </Field>

      <Field className="sm:col-span-2">
        <FieldLabel htmlFor="member-whatsapp">Gruppo WhatsApp</FieldLabel>
        <label
          htmlFor="member-whatsapp"
          className="flex min-h-11 w-fit cursor-pointer items-center gap-2 rounded-md border border-input px-3 text-sm transition-colors hover:bg-accent/40 md:min-h-9"
        >
          <Checkbox
            id="member-whatsapp"
            checked={form.whatsappGroup}
            onCheckedChange={(checked) => onChange("whatsappGroup", checked === true)}
          />
          <span>{form.whatsappGroup ? "Aggiunto al gruppo" : "Non ancora aggiunto"}</span>
        </label>
      </Field>

      <h3 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase sm:col-span-2">
        Note
      </h3>

      <Field className="sm:col-span-2">
        <FieldLabel htmlFor="member-notes">Note</FieldLabel>
        <Textarea
          id="member-notes"
          maxLength={500}
          rows={3}
          value={form.notes}
          onChange={(event) => onChange("notes", event.target.value)}
          placeholder="Informazioni utili, per esempio il gruppo di allenamento."
        />
        <FieldDescription>
          Non inserire dati sanitari o altre informazioni sensibili (GDPR).
        </FieldDescription>
      </Field>
    </>
  );
}
