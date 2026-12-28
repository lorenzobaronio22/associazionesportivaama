/**
 * The list recomputes the renewal state in the browser, with the same rule the
 * server uses, so switching card type is instant and needs no extra request.
 * The name rule comes from the same place, so an empty name shows the API's own
 * message under the input. The card field rules do the same for the card form.
 *
 * `MemberCard` is the wire shape of a card: it is declared once, next to the
 * renewal rule that reads it, and the SPA types its responses with it.
 */
export {
  GENERIC_ERROR,
  assertExpiryOrder,
  normalizeCardTier,
  normalizeCents,
  normalizeDate,
  normalizeEmail,
  normalizeName,
  renewalOf,
  resolveExpiry,
} from "../../../api/worker/domain/member-rules";
export type { MemberCard } from "../../../api/worker/domain/member-rules";
