/**
 * The one update rule the stores share: apply the fields a request sent.
 *
 * A field the request omitted stays untouched. A field it sent is normalized,
 * compared with the stored value and written into the patch, so the audit
 * line and the row update cannot disagree.
 */
import { hasField } from "./member-rules";

export function fieldPatcher<S extends object, I extends object, P extends object>(
  existing: S,
  input: I,
  patch: P,
  diff: (label: string, before: string | null, after: string | null) => void,
) {
  return function apply<K extends keyof P & keyof I & keyof S>(
    key: K,
    label: string,
    normalize: (value: I[K]) => P[K],
    format: (value: S[K] | P[K]) => string | null,
  ): void {
    if (!hasField(input, key)) return;
    const value = normalize(input[key]);
    diff(label, format(existing[key]), format(value));
    patch[key] = value;
  };
}

/** Audit formatting for a text value: as it is stored, or null when empty. */
export function plainText(value: string | null | undefined): string | null {
  return value ?? null;
}