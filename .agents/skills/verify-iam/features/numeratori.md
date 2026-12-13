# Numeratori

One counter per card type: it supplies the next progressive card number and
advances in the same operation that creates the card.

## Sub-features

- List of counters, one row each: the card type with an **Attivo** or
  **Archiviato** badge, then a muted line `Prossimo numero N`. There are no
  columns and no table header.
- **Nuovo numeratore** (disabled when all three card types already have one);
  the dialog pre-selects a free type.
- Edit the next number (the type is locked when editing).
- Archive a counter (frees the type for a new one) and restore it.
- **Mostra archiviati (N)** toggle appears only when archived counters exist.
- The card form's **Prossimo numero** button reads the active counter for the
  selected card type.

## How to get to it (user POV)

1. Sidebar **Numeratori** → `/numeratori`, heading **Numeratori**.
2. **Nuovo numeratore** → dialog **Nuovo numeratore**: `#numerator-type`
   (`NativeSelect`, options for types that are already active are disabled and
   suffixed `— già attivo`) and `#numerator-value` (starting value, default `1`)
   → **Salva**.
3. Row actions: **Modifica il numeratore di <tipo>**,
   **Archivia il numeratore di <tipo>** (confirm **Archiviare il numeratore?**),
   **Ripristina il numeratore di <tipo>** for archived rows.

## Driving it with the browser harness

1. `preview {action:"open", url:"http://localhost:5173/numeratori"}`; wait for the
   heading.
2. If the type you want is taken, either edit the existing counter or archive it
   first — the type appears as `— già attivo` and cannot be selected.
3. **Nuovo numeratore** → choose `#numerator-type`, set `#numerator-value` to
   e.g. `1001` → **Salva**. Assert a row whose title is the card type and whose
   muted line reads `Prossimo numero 1001`.
4. Consume it: **Associati** → **Modifica <nome>** → **Aggiungi tessera** →
   same type → **Prossimo numero** fills `1001` → **Salva tessera**.
5. Return to **Numeratori** and assert the row now reads `1002`.
6. Prove in D1: the counter's `next_value` advanced and `audit_log` has the card
   creation by the signed-in email.

## Gotchas

- One active counter per type. Archiving is what frees the type; restoring
  works only while no new counter has taken that type.
- The value is a positive integer (`worker/domain/numerator-rules.ts`); invalid
  input keeps the message under `#numerator-value`.
- The counter advances on **card creation**, not when **Prossimo numero** fills
  the input. Testing only the button proves nothing.
- Archiving a counter does not touch cards already issued.
- `#numerator-type` is disabled in edit mode: to change the type, archive and
  create another.
