/**
 * The one update rule the stores share: apply the fields a request sent.
 *
 * A field the request omitted stays untouched. A field it sent is normalized,
 * compared with the stored value and written into the patch, so the audit
 * line and the row update cannot disagree.
 */
import { hasField } from "./member-rules";

export type DiffFn = (label: string, before: string | null, after: string | null) => void;

/**
 * Formats a stored or normalized value as the audit line shows it. Text fields
 * pass through with `plainText`; enums, booleans and amounts give their label.
 */
export type FormatFn<T> = (value: T) => string | null;

export function fieldPatcher<S extends object, I extends object, P extends object>(
  existing: S,
  input: I,
  patch: P,
  diff: DiffFn,
) {
  return function apply<K extends keyof P & keyof I & keyof S>(
    key: K,
    label: string,
    normalize: (value: I[K]) => P[K],
    format: FormatFn<S[K] | P[K]>,
  ): void {
    if (!hasField(input, key)) return;
    const value = normalize(input[key]);
    diff(label, format(existing[key]), format(value));
    patch[key] = value;
  };
}

/** Audit formatting for a text value: as it is stored, or null when empty. */
export const plainText: FormatFn<string | null | undefined> = (value) => value ?? null;
