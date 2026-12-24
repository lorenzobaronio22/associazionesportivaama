import { normalizeCents } from "@/lib/member-rules";

/** Timestamps (createdAt, audit rows): date and time. */
export function formatDate(value: string): string {
  return new Intl.DateTimeFormat("it-IT", { dateStyle: "medium", timeStyle: "short" }).format(new Date(value));
}

/** Calendar dates stored as `YYYY-MM-DD` (birth date, card expiry). */
export function formatDay(value: string | null | undefined): string {
  if (!value) return "—";
  return new Intl.DateTimeFormat("it-IT", { day: "2-digit", month: "short", year: "numeric" }).format(
    new Date(`${value}T00:00:00`),
  );
}

/** Amounts are always stored in euro cents. */
export function formatEuro(cents: number | null | undefined): string {
  if (cents === null || cents === undefined) return "—";
  return new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR" }).format(cents / 100);
}

/** The message a failure shows when it carries none of its own. */
export const GENERIC_ERROR = "Si è verificato un errore. Riprova.";

/** A caught error as the message to show: the API's own, or a generic retry. */
export function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : GENERIC_ERROR;
}

/**
 * Runs one of the domain's own rules and returns the message when it refuses,
 * so the input shows the text the API would send instead of a second copy of
 * the rule. `null` means the value is accepted.
 */
export function ruleMessage(run: () => unknown): string | null {
  try {
    run();
    return null;
  } catch (error) {
    return messageOf(error);
  }
}

/** Cents back to the text of a euro field ("25,00"), the inverse of `readCents`. */
export function centsToInput(cents: number | null): string {
  return cents === null ? "" : (cents / 100).toFixed(2).replace(".", ",");
}

/**
 * Reads a euro field ("25,00", "25.00" or "€ 25") as integer cents, checked with
 * the rule the API applies, so the message under the input is the API's own:
 * "Importo: importo non valido.", "… importo troppo alto." and so on.
 */
export function readCents(
  text: string,
  label: string,
): { cents: number | null; error: string | null } {
  const cleaned = text.replace(/[€\s]/g, "").replace(",", ".");
  const cents = cleaned ? Math.round(Number(cleaned) * 100) : null;
  try {
    return { cents: normalizeCents(cents, label), error: null };
  } catch (error) {
    return { cents: null, error: error instanceof Error ? error.message : null };
  }
}
