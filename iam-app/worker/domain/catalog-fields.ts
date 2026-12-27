/**
 * The service catalogue vocabulary, shared by the domain, the MCP tools and the
 * web UI. Values stored in the database and exchanged over the API are stable
 * English keys; the `*_LABELS` maps hold the Italian copy.
 */

/** What kind of activity a catalogue entry describes. */
export const SERVICE_CATEGORIES = ["event", "retreat", "training", "team_building"] as const;

export type ServiceCategory = (typeof SERVICE_CATEGORIES)[number];

export const SERVICE_CATEGORY_LABELS: Record<ServiceCategory, string> = {
  event: "Evento",
  retreat: "Retreat",
  training: "Formazione",
  team_building: "Team building",
};

/**
 * The body an edition is run under. Informational: the VAT regime never depends
 * on it, only on the participant's membership of the association.
 */
export const ISSUERS = ["ama", "csen", "csi", "other"] as const;

export type Issuer = (typeof ISSUERS)[number];

export const ISSUER_LABELS: Record<Issuer, string> = {
  ama: "AMA",
  csen: "CSEN",
  csi: "CSI",
  other: "Altro",
};

/**
 * How a participant contributes to an edition. `free` is not "an amount of
 * zero": it is a different nature, so it never carries a VAT regime. `donation`
 * is a liberality and stays out of the amounts still to be collected.
 */
export const CONTRIBUTION_KINDS = ["standard", "donation", "free"] as const;

export type ContributionKind = (typeof CONTRIBUTION_KINDS)[number];

export const CONTRIBUTION_KIND_LABELS: Record<ContributionKind, string> = {
  standard: "Quota di partecipazione",
  donation: "Donazione",
  free: "Gratuito",
};

/**
 * The VAT outcomes the association records. `null` on a participation means
 * "to be determined": the domain never guesses a tax regime.
 */
export const VAT_REGIMES = ["not_subject", "exempt", "taxable"] as const;

export type VatRegime = (typeof VAT_REGIMES)[number];

export const VAT_REGIME_LABELS: Record<VatRegime, string> = {
  not_subject: "Fuori campo",
  exempt: "Esente",
  taxable: "Imponibile",
};

/** Shown when `vatRegime` is null, so the UI and the assistant speak alike. */
export const VAT_UNDETERMINED_LABEL = "Da determinare";

export function vatRegimeLabel(regime: VatRegime | null): string {
  return regime ? VAT_REGIME_LABELS[regime] : VAT_UNDETERMINED_LABEL;
}
