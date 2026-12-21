# Tessere

A member's card history, inside the member dialog. A renewal is a **new row**,
never an edit of the old one.

## Sub-features

- History list with type, tier badge, number, expiry, amount and fee.
- Add a card, edit a card, remove a card (with **Rimuovere questa tessera?**
  confirmation).
- **Prossimo numero**: fills the number from the active numerator for that type
  (the button exists only when a numerator is active).
- AMA cards require a tier (Gold/Silver); other types must not have one.
- Expiry is always present: empty means issue date + 365 years.
- Overlap rule: a card of the same type may not overlap another's validity.
- Renewal badge in the members list derives from the latest expiry of the type
  currently selected in **Calcola su** — never stored.

## How to get to it (user POV)

1. **Associati** → **Modifica <nome>** → dialog **Modifica associato**.
2. Scroll to the **Tessere** section (below the *Note* field, above the
   **Servizi** section).
3. **Aggiungi tessera** opens the inline form; it is inline, not a nested dialog.
4. A saved card appears in the list immediately. The other fields in the member
   dialog still need **Salva** — the two saves are separate.

## Driving it with the browser harness

1. Open the member dialog (**Modifica <nome>**) and wait for
   `role=dialog[name="Modifica associato"]`.
2. Click **Aggiungi tessera**; the form fields appear in place.
3. Choose `#card-type` = `ama` (native select), then `#card-tier` = `gold`.
4. Fill `#card-number` with digits, `#card-issued` with a past ISO date
   (`2026-01-10`), leave `#card-expires` empty to exercise the 365-year
   derivation, and `#card-amount` with `25,00`.
5. Click **Salva tessera**. Wait for the form to close and the card list to grow.
6. Assert: a row with **Tessera AMA**, the **Gold** badge, `N. <number>`,
   `scade il <date>` far in the future, `Importo 25,00 €`.
7. Close the dialog and assert the member row changed from **Senza tessera** to
   **In corso** with `fino al <date>`.
8. Prove in D1: `audit_log` has `members.cards.create`, the actor email, and a
   `detail` starting `Aggiunta: Tessera AMA Gold …`. Editing a card writes
   `members.cards.update`; removing one writes `members.cards.delete`.

## Gotchas

- The card fields belong to the **member dialog**; closing it discards an
  unsaved draft. A saved card survives — it was already sent to `/api`.
- `#card-amount` / `#card-fee` take euro text (`25,00`), read by `readCents`
  (`src/lib/format.ts`), which rounds to the nearest cent: `12,505` is accepted
  and stored as `12,51 €` (measured 2026-12-09). Only a non-numeric, negative or
  over-limit amount is refused.
- Both dates empty → **Indica la data di rilascio o la scadenza della tessera.**
  Both accept a future date: `worker/domain/member-cards.ts` normalizes each
  with `allowFuture`, so only the order is policed — the expiry may not precede
  the issue date. The missing-date and the order message show inline under the
  two date fields, not as a toast.
- `tier` on a non-AMA card → **Il livello Gold/Silver vale solo per la tessera AMA.**
  AMA without a tier → **Indica il livello della tessera AMA: gold o silver.**
  The tier message shows inline under **Livello**.
- An overlapping same-type card is refused by the domain, and the message shows
  in a toast, not under the field.
- **Prossimo numero** creates nothing: it only fills the input. The counter
  advances when the card is created.
- A new card starts with `#card-type` = **Tessera AMA** (`emptyCardForm` in
  `src/lib/member-form.ts`), so the tier select is shown at once; the other types
  hide it.
- Removing a card is a hard delete of that row (the operation stays in
  `audit_log` as `members.cards.delete`); renewing means adding a new card, not
  editing.
