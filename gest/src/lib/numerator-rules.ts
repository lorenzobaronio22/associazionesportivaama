/**
 * The numerator rule is defined next to the domain code, so the form shows the
 * same message the API returns. The SPA imports it through this shim, never
 * from the worker directory directly.
 */
export { normalizeNumeratorValue } from "../../../api/worker/domain/numerator-rules";
