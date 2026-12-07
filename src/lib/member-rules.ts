/**
 * The list recomputes the renewal state in the browser, with the same rule the
 * server uses, so switching card type is instant and needs no extra request.
 * The name rule comes from the same place, so an empty name shows the API's own
 * message under the input.
 */
export {
  normalizeCents,
  normalizeEmail,
  normalizeName,
  renewalOf,
} from "../../worker/domain/member-rules";
