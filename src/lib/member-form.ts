import type { Member, MemberCard, MemberInput } from "@/lib/api";
import { centsToInput, ruleMessage } from "@/lib/format";
import {
  CARD_TYPES,
  DEFAULT_RUOLO,
  DEFAULT_STATUS,
  type CardTier,
  type CardType,
  type MemberStatus,
  type Ruolo,
} from "@/lib/member-fields";
import { normalizeEmail, normalizeName } from "@/lib/member-rules";

/** The card type driving the "Tessera …" column, stored per browser. */
export const CARD_TYPE_VIEW_KEY = "iam-app.cardTypeView";

export function isCardType(value: string | null | undefined): value is CardType {
  return CARD_TYPES.some((type) => type === value);
}

export interface MemberForm {
  name: string;
  birthDate: string;
  birthPlace: string;
  birthProvince: string;
  birthCountry: string;
  codiceFiscale: string;
  email: string;
  phone: string;
  ruolo: Ruolo;
  status: MemberStatus;
  joinedAt: string;
  whatsappGroup: boolean;
  welcomeEmailSentAt: string;
  notes: string;
}

export function emptyForm(): MemberForm {
  return {
    name: "",
    birthDate: "",
    birthPlace: "",
    birthProvince: "",
    birthCountry: "IT",
    codiceFiscale: "",
    email: "",
    phone: "",
    ruolo: DEFAULT_RUOLO,
    status: DEFAULT_STATUS,
    // Often unknown at registration: the domain accepts an empty date.
    joinedAt: "",
    whatsappGroup: false,
    welcomeEmailSentAt: "",
    notes: "",
  };
}

export function formFrom(member: Member): MemberForm {
  return {
    name: member.name,
    birthDate: member.birthDate ?? "",
    birthPlace: member.birthPlace ?? "",
    birthProvince: member.birthProvince ?? "",
    birthCountry: member.birthCountry ?? "",
    codiceFiscale: member.codiceFiscale ?? "",
    email: member.email ?? "",
    phone: member.phone ?? "",
    ruolo: member.ruolo,
    status: member.status,
    joinedAt: member.joinedAt ?? "",
    whatsappGroup: member.whatsappGroup,
    welcomeEmailSentAt: member.welcomeEmailSentAt ?? "",
    notes: member.notes ?? "",
  };
}

/** Empty inputs mean "no value", which the API stores as null. */
export function toPayload(form: MemberForm): MemberInput {
  return {
    name: form.name.trim(),
    birthDate: form.birthDate || null,
    birthPlace: form.birthPlace.trim() || null,
    birthProvince: form.birthProvince.trim() || null,
    birthCountry: form.birthCountry.trim() || null,
    codiceFiscale: form.codiceFiscale.trim() || null,
    email: form.email.trim() || null,
    phone: form.phone.trim() || null,
    ruolo: form.ruolo,
    status: form.status,
    joinedAt: form.joinedAt || null,
    whatsappGroup: form.whatsappGroup,
    welcomeEmailSentAt: form.welcomeEmailSentAt || null,
    notes: form.notes.trim() || null,
  };
}

export interface CardForm {
  type: CardType;
  tier: CardTier | "";
  cardNumber: string;
  issuedOn: string;
  expiresOn: string;
  amount: string;
  fee: string;
}

export function emptyCardForm(): CardForm {
  return {
    // AMA is the card the association issues most, and the only one whose
    // numerator is normally active: a new card starts from the type that can
    // give it a number.
    type: "ama",
    tier: "",
    cardNumber: "",
    issuedOn: "",
    expiresOn: "",
    amount: "",
    fee: "",
  };
}

export function cardFormFrom(card: MemberCard): CardForm {
  return {
    type: card.type,
    tier: card.tier ?? "",
    cardNumber: card.cardNumber ?? "",
    issuedOn: card.issuedOn ?? "",
    expiresOn: card.expiresOn,
    amount: centsToInput(card.amountCents),
    fee: centsToInput(card.feeCents),
  };
}

/** The domain's own rule, so an empty name shows the API's message. */
export function nameErrorOf(name: string): string | null {
  return ruleMessage(() => normalizeName(name));
}

/** Empty is allowed; anything else must pass the API's own email rule. */
export function emailErrorOf(email: string): string | null {
  return ruleMessage(() => normalizeEmail(email));
}

export function contactLine(member: Member): string {
  return [member.email, member.phone].filter(Boolean).join(" · ");
}
